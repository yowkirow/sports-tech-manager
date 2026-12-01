import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { handleProductionRequest, MAX_BATCH_JOBS, productionReadyGuard } from '../../worker/production-api.ts';
import { PRODUCTION_READY_CONDITION } from '../../worker/order-store.ts';
import { HttpError } from '../../worker/errors.ts';

const directory = new URL('../../worker/migrations/', import.meta.url);
const migrations = readdirSync(directory).filter(name => name.endsWith('.sql')).sort()
    .map(name => readFileSync(new URL(name, directory), 'utf8'));
const SOURCE = '00000000-0000-4000-8000-000000000001';
const SECOND = '00000000-0000-4000-8000-000000000002';
const owner = { id: 'owner', email: 'owner@example.invalid', role: 'owner' };
const printer = { id: 'printer', email: 'printer@example.invalid', role: 'print_operator' };
const other = { id: 'other', email: 'other@example.invalid', role: 'print_operator' };
let sequence = 0;
const requestId = () => `production-test-${++sequence}`;

// Actual SQLite migrations and atomic rollback, not a SQL-string mock. Remote
// D1 limits/network behavior remain deployment checks owned by the coordinator.
class LocalD1 {
    constructor(t) {
        this.sqlite = new DatabaseSync(':memory:');
        for (const migration of migrations) this.sqlite.exec(migration);
        this.beforeBatch = null;
        t.after(() => this.sqlite.close());
    }
    prepare(sql) {
        const db = this;
        return {
            sql, values: [],
            bind(...values) {
                assert.ok(values.length <= 100);
                assert.ok(values.every(value => value !== undefined));
                this.values = values;
                return this;
            },
            async all() { return db.execute(this); }
        };
    }
    execute(statement) {
        return { success: true, results: this.sqlite.prepare(statement.sql).all(...statement.values), meta: {} };
    }
    async batch(statements) {
        const hook = this.beforeBatch;
        this.beforeBatch = null;
        if (hook) await hook();
        this.sqlite.exec('BEGIN');
        try {
            const result = statements.map(statement => this.execute(statement));
            this.sqlite.exec('COMMIT');
            return result;
        } catch (error) {
            this.sqlite.exec('ROLLBACK');
            throw new Error('D1_ERROR: atomic batch failed: SQLITE_CONSTRAINT_CHECK', {
                cause: new Error(`D1_ERROR: ${error.message}: SQLITE_CONSTRAINT`)
            });
        }
    }
}
function fixture(t, details = {}) {
    const db = new LocalD1(t);
    for (const member of [owner, printer, other, { id: 'reseller', email: 'reseller@example.invalid', role: 'reseller' }]) {
        db.sqlite.prepare('INSERT INTO members(id,email,role) VALUES (?,?,?)').run(member.id, member.email, member.role);
    }
    db.sqlite.prepare("INSERT INTO member_profiles(member_id,profile) VALUES ('printer',?)")
        .run(JSON.stringify({ full_name: 'Sam', privateProfileField: 'PRIVATE PROFILE' }));
    db.sqlite.exec("INSERT INTO orders(id) VALUES ('ST-PRINT');");
    const base = {
        orderId: 'ST-PRINT', itemName: 'Court shirt', quantity: 10, brand: 'Sypik', size: 'M', color: 'Black',
        status: 'paid', customerName: 'PRIVATE CUSTOMER', contactNumber: 'PRIVATE CONTACT',
        customerAddress: 'PRIVATE ADDRESS', receiptUrl: 'PRIVATE RECEIPT', comments: ['PRIVATE COMMENT'],
        inventoryCost: 'PRIVATE COST', ...details
    };
    db.sqlite.prepare(`INSERT INTO transactions(id,type,category,amount,date,details,order_id)
        VALUES (?,'sale','Shirts','500','2026-09-17T00:00:00Z',?,'ST-PRINT')`).run(SOURCE, JSON.stringify(base));
    db.sqlite.prepare(`INSERT INTO transactions(id,type,category,amount,date,details,order_id)
        VALUES (?,'sale','Balls','25','2026-09-17T00:00:00Z',?,'ST-PRINT')`).run(SECOND,
        JSON.stringify({ orderId: 'ST-PRINT', itemName: 'Ball', quantity: 1, status: 'paid' }));
    return { db, env: { DB: db, PRINT_QUEUE_ENABLED: 'true', GUEST_TOKEN_SECRET: 'production-fixture-secret-0123456789abcdef' } };
}
async function call(f, path = '/jobs', body, member = owner, method = body === undefined ? 'GET' : 'POST') {
    const response = await handleProductionRequest(new Request(`https://example.invalid${path.startsWith('/api/') ? path : `/api/production${path}`}`, {
        method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    }), f.env, member);
    return response ? response.json() : null;
}
const failure = (status, code) => error => {
    assert.ok(error instanceof HttpError, error.stack);
    assert.equal(error.status, status);
    if (code) assert.equal(error.code, code);
    return true;
};
async function prepare(f, extra = {}) {
    const { sources } = await call(f, '/sources');
    const source = sources.find(source => source.sourceId === (extra.sourceId || SOURCE)
        && (extra.itemIndex === undefined || source.itemIndex === extra.itemIndex));
    return (await call(f, '/jobs', { sourceId: SOURCE, assigneeId: printer.id,
        expectedSourceToken: source?.sourceToken, requestId: requestId(), instructions: 'Use the separately supplied artwork.', ...extra })).job;
}
async function release(f, job, extra = {}) {
    return (await call(f, `/jobs/${job.id}/release`, { expectedVersion: job.version,
        requestId: requestId(), artworkReady: true, blanksReady: true, ...extra })).job;
}
async function progress(f, job, action, extra = {}, member = printer) {
    return (await call(f, `/jobs/${job.id}/progress`, { expectedVersion: job.version,
        requestId: requestId(), action, ...extra }, member)).job;
}
async function qa(f, job, accepted, rejected, extra = {}) {
    return (await call(f, `/jobs/${job.id}/qa`, { expectedVersion: job.version,
        requestId: requestId(), accepted, rejected, ...(rejected ? { note: 'Align the print again.' } : {}), ...extra })).job;
}
function changeSource(f, change, id = SOURCE) {
    const details = JSON.parse(f.db.sqlite.prepare('SELECT details FROM transactions WHERE id=?').get(id).details);
    f.db.sqlite.prepare('UPDATE transactions SET details=? WHERE id=?').run(JSON.stringify({ ...details, ...change }), id);
}
function snapshot(f) {
    return Object.fromEntries(['transactions', 'orders', 'production_jobs', 'production_events', 'production_request_receipts', '_production_guards']
        .map(table => [table, f.db.sqlite.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all()]));
}

test('flag defaults disabled and gates employee preparation as well as queue', async t => {
    const f = fixture(t);
    for (const flag of [undefined, 'false', 'TRUE', '1']) {
        f.env.PRINT_QUEUE_ENABLED = flag;
        await assert.rejects(call(f), failure(404));
        await assert.rejects(call(f, '/api/members', { email: 'worker@example.invalid', role: 'print_operator', requestId: requestId() }), failure(404));
    }
    assert.equal(await call(f, '/api/members'), null);
});

test('employees see only their released jobs, safe explicit fields and safe actor names', async t => {
    const f = fixture(t);
    let job = await prepare(f);
    assert.deepEqual((await call(f, '/jobs', undefined, printer)).jobs, []);
    job = await release(f, job);
    assert.deepEqual((await call(f, '/jobs', undefined, other)).jobs, []);
    const response = await call(f, '/jobs?orderId=ST-PRINT', undefined, printer);
    assert.equal(response.jobs.length, 1);
    assert.equal(response.jobs[0].assignee.name, 'Sam');
    assert.equal(response.jobs[0].jobCode, job.jobCode);
    // Owner decision 2026-10-13: the customer's name is shown for package labels; nothing else.
    assert.equal(response.jobs[0].customerName, 'PRIVATE CUSTOMER');
    const encoded = JSON.stringify(response);
    for (const forbidden of ['PRIVATE CONTACT', 'PRIVATE ADDRESS', 'PRIVATE RECEIPT', 'PRIVATE COMMENT', 'PRIVATE COST', 'PRIVATE PROFILE', 'ST-PRINT']) {
        assert.ok(!encoded.includes(forbidden), forbidden);
    }
    const { customerName, ...rest } = response.jobs[0];
    const others = JSON.stringify({ ...response, jobs: [rest] });
    for (const forbidden of ['PRIVATE', 'email', 'sourceId', 'orderId', 'amount', 'customer', 'receipt', 'cost', 'contact', 'shipping']) {
        assert.ok(!others.toLowerCase().includes(forbidden.toLowerCase()), forbidden);
    }
    assert.deepEqual(Object.keys(response.jobs[0]).sort(), [
        'accepted', 'assignee', 'awaitingQA', 'brand', 'color', 'customerName', 'designImageUrl', 'designName', 'events', 'id', 'instructions',
        'jobCode', 'packageKey', 'rejected', 'releasedAt', 'remainingToPrint', 'required', 'reworkRemaining', 'size', 'status', 'bookingNumber', 'updatedAt', 'version'
    ].sort());
    // An opaque grouping key, never the order number.
    assert.match(response.jobs[0].packageKey, /^[0-9a-f]{20}$/);
    // No LBC booking number on this order yet.
    assert.equal(response.jobs[0].bookingNumber, null);
});

test('staff jobs carry one stable package key per order, without the order number', async t => {
    const f = fixture(t);
    f.env.GUEST_TOKEN_SECRET = 'package-secret-for-tests-0123456789abcdef';
    const SAME = '00000000-0000-4000-8000-000000000003';
    const OTHER = '00000000-0000-4000-8000-000000000004';
    shirtOrder(f, SAME, 'ST-PRINT');
    shirtOrder(f, OTHER, 'ST-OTHER');
    const lines = (await call(f, '/sources')).sources.map(lineOf);
    await call(f, '/jobs/batch', { lines, assigneeId: printer.id, release: true, artworkReady: true, blanksReady: true, requestId: requestId() });
    const staff = (await call(f, '/jobs', undefined, printer)).jobs;
    assert.equal(staff.length, 3);
    const keys = staff.map(job => job.packageKey);
    assert.equal(new Set(keys).size, 2, 'two orders, two packages');
    const courtShirtKey = staff.find(job => job.designName === 'Court shirt').packageKey;
    assert.equal(staff.filter(job => job.packageKey === courtShirtKey).length, 2, 'both ST-PRINT shirts share one package');
    assert.ok(keys.every(key => /^[0-9a-f]{20}$/.test(key)));
    assert.ok(!JSON.stringify(staff).includes('ST-PRINT') && !JSON.stringify(staff).includes('ST-OTHER'));
    assert.deepEqual((await call(f, '/jobs', undefined, printer)).jobs.map(job => job.packageKey), keys, 'stable across refreshes');
    const owner = (await call(f)).jobs;
    assert.deepEqual(new Set(owner.map(job => `${job.orderId}:${job.packageKey}`)).size, 2, 'owner keys follow the order too');
    f.env.GUEST_TOKEN_SECRET = 'another-deployment-secret-0123456789abcdef';
    const rotated = (await call(f, '/jobs', undefined, printer)).jobs.map(job => job.packageKey);
    assert.notDeepEqual(rotated, keys, 'keyed by the deployment secret, so an order number cannot be confirmed from a key');
});

test('without a full-strength secret, staff jobs carry no package key at all', async t => {
    const f = fixture(t);
    const job = await prepare(f);
    await release(f, job);
    for (const secret of [undefined, '', 'k'.repeat(31)]) {
        f.env.GUEST_TOKEN_SECRET = secret;
        for (const member of [printer, owner]) {
            const jobs = (await call(f, '/jobs', undefined, member)).jobs;
            assert.equal(jobs.length, 1);
            assert.ok(!Object.hasOwn(jobs[0], 'packageKey'), `no unkeyed hash for ${member.id} with ${JSON.stringify(secret)}`);
        }
    }
});

test('release requires explicit readiness and atomically moves every order row out of pending', async t => {
    const f = fixture(t);
    const job = await prepare(f);
    const before = snapshot(f);
    await assert.rejects(release(f, job, { blanksReady: false }), failure(400));
    assert.deepEqual(snapshot(f), before);
    const released = await release(f, job);
    assert.equal(released.status, 'released');
    assert.equal(f.db.sqlite.prepare("SELECT version FROM orders WHERE id='ST-PRINT'").get().version, 1);
    assert.deepEqual(f.db.sqlite.prepare("SELECT json_extract(details,'$.fulfillmentStatus') AS status FROM transactions").all()
        .map(row => row.status), ['in_progress', 'in_progress']);
    assert.equal(f.db.sqlite.prepare("SELECT count(*) AS n FROM production_events WHERE action='source_changed'").get().n, 0);
});

test('QA waits for the whole package; rejection creates rework without duplicate acceptance', async t => {
    const f = fixture(t);
    let job = await release(f, await prepare(f));
    job = await progress(f, job, 'start');
    assert.equal(job.status, 'printing');
    job = await progress(f, job, 'printed', { quantity: 6 });
    assert.deepEqual([job.awaitingQA, job.accepted, job.remainingToPrint], [6, 0, 4]);
    const before = snapshot(f);
    await assert.rejects(qa(f, job, 4, 2), error => error.status === 409 && error.code === 'production_package_incomplete'
        && /every shirt on this order is printed: 4 shirts still to print/.test(error.message));
    assert.deepEqual(snapshot(f), before);
    job = await progress(f, job, 'printed', { quantity: 4 });
    job = await qa(f, job, 4, 2);
    assert.deepEqual([job.awaitingQA, job.accepted, job.rejected, job.reworkRemaining, job.remainingToPrint], [4, 4, 2, 2, 2]);
    // Reprints of rejected shirts don't hold the rest of the package.
    job = await qa(f, job, 3, 0);
    assert.deepEqual([job.awaitingQA, job.accepted, job.reworkRemaining], [1, 7, 2]);
    job = await progress(f, job, 'printed', { quantity: 2 });
    assert.deepEqual([job.awaitingQA, job.accepted, job.reworkRemaining, job.remainingToPrint], [3, 7, 0, 0]);
    job = await qa(f, job, 3, 0);
    assert.deepEqual([job.status, job.required, job.accepted, job.awaitingQA, job.remainingToPrint], ['completed', 10, 10, 0, 0]);
    assert.equal(job.events.filter(event => event.action === 'qa').length, 3);
    assert.equal((await call(f, '/jobs', undefined, printer)).jobs[0].status, 'completed');
    await assert.rejects(progress(f, job, 'printed', { quantity: 1 }), failure(409));
    await assert.rejects(qa(f, job, 1, 0), failure(409));
});

test('QA waits until every shirt line of the order is queued, released and printed, for single QA and accept all', async t => {
    const f = fixture(t);
    const THIRD = '00000000-0000-4000-8000-000000000003';
    shirtOrder(f, THIRD, 'ST-PRINT');
    const first = await progress(f, await release(f, await prepare(f)), 'printed', { quantity: 10 });
    const waiting = async pattern => {
        const before = snapshot(f);
        await assert.rejects(qa(f, first, 10, 0), error => error.status === 409 && error.code === 'production_package_incomplete'
            && pattern.test(error.message));
        await assert.rejects(call(f, '/qa', acceptAllBody([first])), error => error.status === 409
            && error.code === 'production_package_incomplete' && /Not ready: ST-PRINT \(/.test(error.message) && pattern.test(error.message));
        assert.deepEqual(snapshot(f), before);
    };
    await waiting(/1 shirt line not in the print queue yet/);
    let second = await prepare(f, { sourceId: THIRD });
    await waiting(/1 job not released/);
    second = await release(f, second);
    await waiting(/2 shirts still to print/);
    second = await progress(f, second, 'printed', { quantity: 1 });
    await waiting(/1 shirt still to print/);
    await progress(f, second, 'printed', { quantity: 1 });
    const result = await call(f, `/jobs/${first.id}/qa`, { expectedVersion: first.version, requestId: requestId(), accepted: 10, rejected: 0 });
    assert.deepEqual([result.job.accepted, result.orderReady], [10, false]);

    // A changed shirt line holds its job, and the package waits for the owner's review.
    const g = fixture(t);
    shirtOrder(g, THIRD, 'ST-PRINT');
    const big = await progress(g, await release(g, await prepare(g)), 'printed', { quantity: 10 });
    await progress(g, await release(g, await prepare(g, { sourceId: THIRD })), 'printed', { quantity: 2 });
    changeSource(g, { size: 'XL' }, THIRD);
    await assert.rejects(qa(g, big, 10, 0), error => error.code === 'production_package_incomplete' && /1 job changed and on hold/.test(error.message));
    // An order whose only shirt line is printed is never held by other orders.
    const h = fixture(t);
    shirtOrder(h, THIRD, 'ST-OTHER');
    const alone = await progress(h, await release(h, await prepare(h)), 'printed', { quantity: 10 });
    assert.equal((await qa(h, alone, 10, 0)).status, 'completed');
});

test('reviewed replacement preserves old production counts and creates a fresh releasable draft', async t => {
    const f = fixture(t);
    let job = await release(f, await prepare(f));
    job = await progress(f, job, 'printed', { quantity: 10 });
    job = await qa(f, job, 4, 1);
    changeSource(f, { size: 'XL', quantity: 8 });
    const held = (await call(f)).jobs.find(item => item.id === job.id);
    assert.equal(held.status, 'held');
    const { sources } = await call(f, '/sources');
    const source = sources.find(item => item.sourceId === SOURCE);
    const input = { expectedVersion: held.version, requestId: requestId(), confirmed: true, note: 'Owner approved corrected XL quantity.',
        itemIndex: null, expectedSourceToken: source.sourceToken, assigneeId: printer.id };
    await assert.rejects(call(f, `/jobs/${job.id}/revise`, input, printer), failure(403));
    const revised = (await call(f, `/jobs/${job.id}/revise`, input)).job;
    assert.notEqual(revised.id, job.id);
    assert.deepEqual([revised.status, revised.size, revised.required, revised.accepted, revised.awaitingQA], ['draft', 'XL', 8, 0, 0]);
    const old = f.db.sqlite.prepare('SELECT status,accepted,rejected,pending,superseded_by FROM production_jobs WHERE id=?').get(job.id);
    assert.deepEqual({ ...old }, { status: 'superseded', accepted: 4, rejected: 1, pending: 5, superseded_by: revised.id });
    assert.equal((await call(f, `/jobs/${job.id}/revise`, input)).job.id, revised.id);
    assert.equal((await call(f, '/jobs', undefined, printer)).jobs.length, 0);
    const released = await release(f, revised);
    assert.equal(released.status, 'released');
    assert.equal((await call(f, '/jobs', undefined, printer)).jobs[0].id, revised.id);
});

test('physical edits of accepted work revoke Ready while unrelated financial metadata does not', async t => {
    const f = fixture(t);
    let job = await release(f, await prepare(f));
    job = await progress(f, job, 'printed', { quantity: 10 });
    job = await qa(f, job, 10, 0);
    changeSource(f, { fulfillmentStatus: 'ready', status: 'ready', packingConfirmed: true });
    changeSource(f, { paymentStatus: 'paid' });
    assert.equal(JSON.parse(f.db.sqlite.prepare('SELECT details FROM transactions WHERE id=?').get(SOURCE).details).fulfillmentStatus, 'ready');
    changeSource(f, { size: 'L' });
    assert.equal(JSON.parse(f.db.sqlite.prepare('SELECT details FROM transactions WHERE id=?').get(SOURCE).details).fulfillmentStatus, 'in_progress');
    const original = f.db.sqlite.prepare('SELECT status,accepted,source_changed FROM production_jobs WHERE id=?').get(job.id);
    assert.deepEqual({ ...original }, { status: 'held', accepted: 10, source_changed: 1 });
});

test('owner may retire a held changed-source job without erasing its event history', async t => {
    const f = fixture(t);
    const job = await release(f, await prepare(f));
    changeSource(f, { size: 'L' });
    const held = (await call(f)).jobs.find(item => item.id === job.id);
    assert.equal(held.status, 'held');
    const result = await call(f, `/jobs/${job.id}/revise`, {
        expectedVersion: held.version, requestId: requestId(), confirmed: true,
        note: 'Retired after the order changed.', retireOnly: true
    });
    assert.equal(result.job.status, 'superseded');
    assert.ok(result.job.events.some(event => event.action === 'source_changed'));
    // A retired job no longer gates the order: the owner can mark it Ready or Shipped by hand.
    f.db.sqlite.prepare("UPDATE transactions SET details=json_set(details,'$.fulfillmentStatus','ready') WHERE order_id='ST-PRINT'").run();
    assert.equal(f.db.sqlite.prepare(`SELECT (${PRODUCTION_READY_CONDITION}) AS ok`).get(JSON.stringify(['ST-PRINT'])).ok, 1);
});

test('keeping a job whose shirt is unchanged clears the hold, restores completion and makes the order Ready again', async t => {
    const f = fixture(t);
    let job = await release(f, await prepare(f));
    job = await progress(f, job, 'printed', { quantity: 10 });
    job = await qa(f, job, 10, 0);
    const status = () => JSON.parse(f.db.sqlite.prepare('SELECT details FROM transactions WHERE id=?').get(SOURCE).details).fulfillmentStatus;
    assert.equal(status(), 'ready');
    // An older row gains the fields the order editor writes; the shirt itself is the same.
    changeSource(f, { linkedColor: 'Black', category: 'shirts', name: 'Court shirt' });
    const held = (await call(f)).jobs.find(item => item.id === job.id);
    assert.deepEqual([held.status, held.sourceChanged, held.accepted, status()], ['held', true, 10, 'in_progress']);
    const body = { expectedVersion: held.version, requestId: requestId(), confirmed: true };
    const kept = await call(f, `/jobs/${job.id}/keep`, body);
    assert.deepEqual([kept.job.status, kept.job.sourceChanged, kept.job.accepted, kept.orderReady], ['completed', false, 10, true]);
    assert.deepEqual([kept.job.events[0].action, kept.job.events[0].note], ['kept', 'Same shirt as on the order; nothing to reprint.']);
    assert.equal(status(), 'ready');
    assert.deepEqual(await call(f, `/jobs/${job.id}/keep`, body), kept, 'a replay returns the saved result');
    await assert.rejects(call(f, `/jobs/${job.id}/keep`, { ...body, requestId: requestId() }), failure(409, 'production_conflict'));
    await f.db.batch([productionReadyGuard(f.db, 'ST-PRINT'), f.db.prepare('DELETE FROM _production_guards')]);
});

test('keeping an unfinished job clears the hold so it can be released again with its counts', async t => {
    const f = fixture(t);
    let job = await release(f, await prepare(f));
    job = await progress(f, job, 'printed', { quantity: 4 });
    changeSource(f, { linkedColor: 'Black' });
    const held = (await call(f)).jobs.find(item => item.id === job.id);
    await assert.rejects(release(f, held), failure(409));
    const kept = await call(f, `/jobs/${job.id}/keep`, { expectedVersion: held.version, requestId: requestId(), confirmed: true,
        note: 'Only the color label was filled in.' });
    assert.deepEqual([kept.job.status, kept.job.sourceChanged, kept.job.awaitingQA, kept.orderReady], ['held', false, 4, false]);
    assert.equal(kept.job.events[0].note, 'Only the color label was filled in.');
    const released = await release(f, kept.job);
    assert.deepEqual([released.status, released.awaitingQA], ['released', 4]);
});

test('keep refuses a changed or removed shirt and stays owner-only', async t => {
    const f = fixture(t);
    const job = await release(f, await prepare(f));
    changeSource(f, { size: 'L' });
    let held = (await call(f)).jobs.find(item => item.id === job.id);
    const keep = (extra = {}, member = owner) => call(f, `/jobs/${job.id}/keep`,
        { expectedVersion: held.version, requestId: requestId(), confirmed: true, ...extra }, member);
    await assert.rejects(keep(), error => failure(409, 'production_conflict')(error) && /\(size\)/.test(error.message));
    await assert.rejects(keep({}, printer), failure(403));
    await assert.rejects(keep({ confirmed: false }), failure(403));
    await assert.rejects(keep({ status: 'completed' }), failure(400));
    changeSource(f, { size: 'M', removedFromOrder: true });
    held = (await call(f)).jobs.find(item => item.id === job.id);
    await assert.rejects(keep(), error => failure(409)(error) && /no longer on an open order/.test(error.message));
    assert.equal((await call(f)).jobs.find(item => item.id === job.id).status, 'held');
});

test('quantity validation, overprinting and excess QA rollback all writes', async t => {
    const f = fixture(t);
    const job = await release(f, await prepare(f));
    for (const quantity of [-1, 0, 1.5, '2', null, 100001]) {
        const before = snapshot(f);
        await assert.rejects(progress(f, job, 'printed', { quantity }), failure(400));
        assert.deepEqual(snapshot(f), before);
    }
    const before = snapshot(f);
    await assert.rejects(progress(f, job, 'printed', { quantity: 11 }), failure(409));
    await assert.rejects(qa(f, job, 1, 0), failure(409));
    assert.deepEqual(snapshot(f), before);
});

test('idempotency survives retry and rejects changed payloads and concurrent stale versions', async t => {
    const f = fixture(t);
    let job = await release(f, await prepare(f));
    const body = { expectedVersion: job.version, requestId: requestId(), action: 'printed', quantity: 3 };
    const first = await call(f, `/jobs/${job.id}/progress`, body, printer);
    const replay = await call(f, `/jobs/${job.id}/progress`, body, printer);
    assert.deepEqual(replay, first);
    await assert.rejects(call(f, `/jobs/${job.id}/progress`, { ...body, quantity: 4 }, printer), failure(409, 'production_receipt_conflict'));
    job = first.job;
    const result = await Promise.allSettled([progress(f, job, 'printed', { quantity: 2 }), progress(f, job, 'printed', { quantity: 2 })]);
    assert.equal(result.filter(item => item.status === 'fulfilled').length, 1);
    assert.equal(result.find(item => item.status === 'rejected').reason.status, 409);
    assert.equal((await call(f, '/jobs')).jobs[0].awaitingQA, 5);
});

test('late receipt failure rolls back quantities, audit, revisions and transient guards', async t => {
    const f = fixture(t);
    const job = await release(f, await prepare(f));
    f.db.sqlite.exec(`CREATE TRIGGER fail_production_receipt BEFORE INSERT ON production_request_receipts
        BEGIN SELECT RAISE(ABORT,'production_write'); END;`);
    const before = snapshot(f);
    await assert.rejects(progress(f, job, 'printed', { quantity: 2 }), failure(409));
    assert.deepEqual(snapshot(f), before);
});

test('active role and exact assignment are rechecked inside the atomic batch', async t => {
    const f = fixture(t);
    let job = await release(f, await prepare(f));
    await assert.rejects(progress(f, job, 'start', {}, other), failure(403));
    await assert.rejects(call(f, '/jobs', undefined, { ...printer, role: 'owner' }), failure(403));
    await assert.rejects(call(f, '/sources', undefined, printer), failure(403));
    f.db.beforeBatch = () => f.db.sqlite.prepare('UPDATE production_jobs SET assignee_id=? WHERE id=?').run(other.id, job.id);
    await assert.rejects(progress(f, job, 'printed', { quantity: 2 }), failure(403));
    assert.equal(f.db.sqlite.prepare('SELECT pending FROM production_jobs WHERE id=?').get(job.id).pending, 0);
    job = (await call(f, '/jobs')).jobs[0];
    f.db.beforeBatch = () => f.db.sqlite.prepare("UPDATE members SET active=0 WHERE id='other'").run();
    await assert.rejects(progress(f, job, 'printed', { quantity: 2 }, other), failure(403));
});

test('hold withdraws visibility and even a previously successful receipt cannot bypass withdrawal', async t => {
    const f = fixture(t);
    let job = await release(f, await prepare(f));
    const body = { expectedVersion: job.version, requestId: requestId(), action: 'printed', quantity: 2 };
    job = (await call(f, `/jobs/${job.id}/progress`, body, printer)).job;
    job = (await call(f, `/jobs/${job.id}/hold`, { expectedVersion: job.version, requestId: requestId(), note: 'Wait for owner.' })).job;
    assert.deepEqual((await call(f, '/jobs', undefined, printer)).jobs, []);
    await assert.rejects(call(f, `/jobs/${job.id}/progress`, body, printer), failure(403));
    await assert.rejects(progress(f, job, 'printed', { quantity: 1 }), failure(403));
    job = await release(f, job);
    assert.equal(job.awaitingQA, 2);
    assert.equal((await call(f, '/jobs', undefined, printer)).jobs.length, 1);
});

test('physical source edits hold jobs atomically; financial metadata and returned tags do not', async t => {
    const f = fixture(t);
    let job = await release(f, await prepare(f));
    const original = snapshot(f);
    changeSource(f, { paymentStatus: 'paid', comments: ['PRIVATE NEW COMMENT'], returned: true, returnStatus: 'returned' });
    f.db.sqlite.prepare("UPDATE transactions SET amount='499' WHERE id=?").run(SOURCE);
    job = (await call(f, '/jobs')).jobs[0];
    assert.equal(job.status, 'released');
    assert.equal(job.version, 1);
    assert.deepEqual(snapshot(f).production_events, original.production_events);
    changeSource(f, { quantity: 9 });
    job = (await call(f, '/jobs')).jobs[0];
    assert.equal(job.status, 'held');
    assert.equal(job.sourceChanged, true);
    assert.equal(job.required, 10);
    assert.deepEqual((await call(f, '/jobs', undefined, printer)).jobs, []);
    await assert.rejects(release(f, job), failure(409));
    const heldVersion = job.version;
    const heldEvents = job.events.length;
    changeSource(f, { comments: ['Held financial edit'], paymentStatus: 'unpaid' });
    job = (await call(f, '/jobs')).jobs[0];
    assert.equal(job.version, heldVersion);
    assert.equal(job.events.length, heldEvents);
    changeSource(f, { quantity: 10 });
    await assert.rejects(release(f, job), failure(409));
    job = (await call(f, '/jobs')).jobs[0];
    assert.equal(job.version, heldVersion + 1);
    job = await release(f, job);
    assert.equal(job.sourceChanged, false);
    assert.equal(job.status, 'released');
    assert.equal(f.db.sqlite.prepare('SELECT count(*) AS n FROM transactions').get().n, 2);
});

test('source edits between source selection and creation cannot silently shift a legacy line', async t => {
    const f = fixture(t, { items: [
        { details: { itemName: 'First shirt', quantity: 3, color: 'Black', size: 'M' } },
        { details: { itemName: 'Second shirt', quantity: 7, color: 'White', size: 'L' } }
    ] });
    const { sources } = await call(f, '/sources');
    assert.equal(sources.length, 2);
    const job = await prepare(f, { itemIndex: 0 });
    assert.equal(job.designName, 'First shirt');
    assert.equal(job.required, 3);
    await release(f, job);
    changeSource(f, { items: [{ details: { itemName: 'Second shirt', quantity: 7, color: 'White', size: 'L' } }] });
    const held = (await call(f, '/jobs')).jobs[0];
    assert.equal(held.status, 'held');
    assert.equal(held.designName, 'First shirt');
    await assert.rejects(call(f, '/jobs', { sourceId: SOURCE, itemIndex: 1, expectedSourceToken: sources[1].sourceToken,
        assigneeId: printer.id, requestId: requestId() }), failure(409));
    await assert.rejects(release(f, held), failure(409));
});

test('deleting a source retires its jobs at once, keeping counts, immutable history and pay', async t => {
    const f = fixture(t);
    let job = await release(f, await prepare(f));
    job = await progress(f, job, 'printed', { quantity: 10 });
    job = await qa(f, job, 10, 0);
    const credits = () => f.db.sqlite.prepare("SELECT coalesce(sum(shirts),0) AS n FROM print_wallet_credits WHERE operator_id='printer'").get().n;
    assert.equal(credits(), 10);
    f.db.sqlite.prepare('DELETE FROM transactions WHERE id=?').run(SOURCE);
    const retired = (await call(f, '/jobs')).jobs.find(item => item.id === job.id);
    assert.deepEqual([retired.status, retired.sourceChanged, retired.accepted], ['superseded', true, 10]);
    assert.deepEqual(retired.events.slice(0, 2).map(event => [event.actorName, event.action]),
        [['System', 'superseded'], ['System', 'source_deleted']]);
    assert.equal(credits(), 10, 'retiring never changes print pay');
    assert.deepEqual((await call(f, '/jobs', undefined, printer)).jobs, []);
    assert.equal(JSON.parse(f.db.sqlite.prepare('SELECT details FROM transactions WHERE id=?').get(SECOND).details).fulfillmentStatus,
        'in_progress', 'the rest of the package is open again');
    await assert.rejects(release(f, retired), failure(409));
    await assert.rejects(call(f, `/jobs/${job.id}/revise`, { expectedVersion: retired.version, requestId: requestId(),
        confirmed: true, note: 'Retire again.', retireOnly: true }), failure(409));
    assert.throws(() => f.db.sqlite.prepare('DELETE FROM production_jobs WHERE id=?').run(job.id), /immutable/);
    assert.throws(() => f.db.sqlite.prepare("UPDATE production_events SET note='changed'").run(), /immutable/);
    assert.throws(() => f.db.sqlite.prepare('DELETE FROM production_events').run(), /immutable/);
});

test('migration 0019 retires jobs already held for a deleted source and leaves every other job alone', () => {
    const names = readdirSync(directory).filter(name => name.endsWith('.sql')).sort();
    assert.ok(names.includes('0019_retire_deleted_order_jobs.sql'));
    const db = new DatabaseSync(':memory:');
    for (const name of names.filter(name => name < '0019')) db.exec(readFileSync(new URL(name, directory), 'utf8'));
    db.exec("INSERT INTO members(id,email,role) VALUES ('printer','printer@example.invalid','print_operator')");
    const sale = (id, orderId) => db.prepare(`INSERT INTO transactions(id,type,category,amount,date,details,order_id)
        VALUES (?,'sale','Shirts','500','2026-10-01T00:00:00Z',?,?)`).run(id, JSON.stringify({ orderId, itemName: 'Court shirt',
        quantity: 2, size: 'M', color: 'Black', fulfillmentStatus: 'in_progress' }), orderId);
    const job = (id, sourceId, orderId, status, accepted) => db.prepare(`INSERT INTO production_jobs(id,job_code,source_id,item_index,
        legacy_item_key,order_id,source_fingerprint,snapshot_id,design_name,brand,color,size,required,accepted,assignee_id,status,released_at)
        VALUES (?,?,?,-1,?,?,(SELECT fingerprint FROM production_source_state WHERE source_id=?),'snapshot','Court shirt','Sypik','Black','M',2,?,'printer',?,'2026-10-02T00:00:00Z')`)
        .run(id, id, sourceId, id, orderId, sourceId, accepted, status);
    for (const [id, orderId] of [[SOURCE, 'ST-GONE'], [SECOND, 'ST-KEPT']]) {
        db.prepare('INSERT INTO orders(id) VALUES (?)').run(orderId);
        sale(id, orderId);
    }
    job('gone', SOURCE, 'ST-GONE', 'completed', 2);
    job('open', SECOND, 'ST-KEPT', 'released', 0);
    db.prepare('DELETE FROM transactions WHERE id=?').run(SOURCE);
    const statusOf = id => db.prepare('SELECT status,source_changed,accepted,version FROM production_jobs WHERE id=?').get(id);
    assert.deepEqual({ ...statusOf('gone') }, { status: 'held', source_changed: 1, accepted: 2, version: 1 }, 'the 0005 trigger only held it');
    db.exec(readFileSync(new URL('0019_retire_deleted_order_jobs.sql', directory), 'utf8'));
    assert.deepEqual({ ...statusOf('gone') }, { status: 'superseded', source_changed: 1, accepted: 2, version: 2 });
    assert.deepEqual({ ...statusOf('open') }, { status: 'released', source_changed: 0, accepted: 0, version: 0 });
    assert.deepEqual(db.prepare("SELECT actor_name,action,version FROM production_events WHERE job_id='gone' ORDER BY id").all().map(row => ({ ...row })),
        [{ actor_name: 'System', action: 'source_deleted', version: 1 }, { actor_name: 'System', action: 'superseded', version: 2 }]);
    db.prepare('DELETE FROM transactions WHERE id=?').run(SECOND);
    assert.equal(statusOf('open').status, 'superseded', 'the new trigger retires on delete');
    db.close();
});

test('one source variant gets one full-quantity job, never a ball or removed sale', async t => {
    const f = fixture(t);
    await assert.rejects(prepare(f, { quantity: 3 }), failure(400));
    await prepare(f);
    await assert.rejects(prepare(f), failure(409));
    await assert.rejects(prepare(f, { sourceId: SECOND, expectedSourceToken: 'unused' }), failure(400));
    changeSource(f, { removedFromOrder: true });
    assert.equal((await call(f, '/sources')).sources.length, 0);
    await assert.rejects(prepare(f, { expectedSourceToken: 'unused' }), failure(400));
});

test('source race at job creation uses atomic snapshot guard rather than earlier read', async t => {
    const f = fixture(t);
    f.db.beforeBatch = () => changeSource(f, { quantity: 8 });
    await assert.rejects(prepare(f), failure(409));
    assert.equal(f.db.sqlite.prepare('SELECT count(*) AS n FROM production_jobs').get().n, 0);
});

test('employee invitation is owner-only, idempotent, not a Cloudflare grant and cannot escalate roles', async t => {
    const f = fixture(t);
    const body = { email: 'New.Employee@example.invalid', name: 'New employee', role: 'print_operator', requestId: requestId() };
    const response = await call(f, '/api/members', body);
    assert.equal(response.member.role, 'print_operator');
    assert.equal(response.member.email, 'new.employee@example.invalid');
    assert.equal(response.member.name, 'New employee');
    assert.deepEqual(JSON.parse(f.db.sqlite.prepare('SELECT profile FROM member_profiles WHERE member_id=?')
        .get(response.member.id).profile), { full_name: 'New employee' });
    assert.equal(f.db.sqlite.prepare("SELECT count(*) AS n FROM sqlite_master WHERE name='production_operator_profiles'").get().n, 0);
    assert.match(response.accessNotice, /code sent to this email/);
    assert.deepEqual(await call(f, '/api/members', body), response);
    await assert.rejects(call(f, '/api/members', { ...body, requestId: requestId() }), failure(409));
    await assert.rejects(call(f, '/api/members', { ...body, role: 'owner', requestId: requestId() }), failure(400));
    await assert.rejects(call(f, '/api/members', { ...body, email: owner.email, requestId: requestId() }), failure(400));
    await assert.rejects(call(f, '/api/members', { ...body, email: 'a@example.invalid,b@example.invalid', requestId: requestId() }), failure(400));
    await assert.rejects(call(f, '/api/members', body, printer), failure(403));
    await assert.rejects(call(f, '/api/members/owner', { active: false, requestId: requestId() }, owner, 'PATCH'), failure(400));
    await assert.rejects(call(f, '/api/members/reseller', { active: false, requestId: requestId() }, owner, 'PATCH'), failure(403));
});

test('offboarding holds active jobs in the membership batch and prevents reads and writes', async t => {
    const f = fixture(t);
    const job = await release(f, await prepare(f));
    await call(f, '/api/members/printer', { active: false, requestId: requestId() }, owner, 'PATCH');
    const held = (await call(f, '/jobs')).jobs[0];
    assert.equal(held.status, 'held');
    assert.equal(held.events[0].action, 'operator_revoked');
    await assert.rejects(call(f, '/jobs', undefined, printer), failure(403));
    await assert.rejects(progress(f, job, 'printed', { quantity: 1 }), failure(403));
    await assert.rejects(release(f, held), failure(403));
    const reassigned = await release(f, held, { assigneeId: other.id });
    assert.equal(reassigned.assignee.id, other.id);
    assert.equal((await call(f, '/jobs', undefined, other)).jobs.length, 1);
});

test('problem status requires a note and does not consume quantity or inventory', async t => {
    const f = fixture(t);
    let job = await release(f, await prepare(f));
    const before = snapshot(f).transactions;
    await assert.rejects(progress(f, job, 'problem'), failure(400));
    job = await progress(f, job, 'problem', { note: 'Blank has a mark.' });
    assert.deepEqual([job.status, job.awaitingQA, job.accepted, job.remainingToPrint], ['problem', 0, 0, 10]);
    assert.deepEqual(snapshot(f).transactions, before);
    assert.equal(job.events[0].actorName, 'Sam');
    assert.equal(f.db.sqlite.prepare('SELECT count(*) AS n FROM _production_guards').get().n, 0);
});

test('QA receipt replay never accepts twice and employee cannot perform owner actions', async t => {
    const f = fixture(t);
    let job = await release(f, await prepare(f));
    job = await progress(f, job, 'printed', { quantity: 10 });
    const body = { expectedVersion: job.version, requestId: requestId(), accepted: 2, rejected: 1, note: 'Recheck alignment.' };
    await assert.rejects(call(f, `/jobs/${job.id}/qa`, body, printer), failure(403));
    await assert.rejects(call(f, `/jobs/${job.id}/hold`, {
        expectedVersion: job.version, requestId: requestId(), note: 'Hold.'
    }, printer), failure(403));
    const first = await call(f, `/jobs/${job.id}/qa`, body);
    const before = snapshot(f);
    assert.deepEqual(await call(f, `/jobs/${job.id}/qa`, body), first);
    assert.deepEqual(snapshot(f), before);
    assert.deepEqual([first.job.accepted, first.job.awaitingQA, first.job.reworkRemaining], [2, 7, 1]);
});

test('late offboarding failure rolls back membership, withdrawal and audit together', async t => {
    const f = fixture(t);
    const job = await release(f, await prepare(f));
    f.db.sqlite.exec(`CREATE TRIGGER fail_offboarding_receipt BEFORE INSERT ON production_request_receipts
        BEGIN SELECT RAISE(ABORT,'production_write'); END;`);
    const before = snapshot(f);
    await assert.rejects(call(f, '/api/members/printer', { active: false, requestId: requestId() }, owner, 'PATCH'), failure(409));
    assert.deepEqual(snapshot(f), before);
    assert.equal(f.db.sqlite.prepare("SELECT active FROM members WHERE id='printer'").get().active, 1);
    assert.equal((await call(f, '/jobs', undefined, printer)).jobs[0].id, job.id);
});

test('changing product identity holds a released job even if its display labels match', async t => {
    const f = fixture(t, { productId: 'original-product' });
    await release(f, await prepare(f));
    changeSource(f, { productId: 'replacement-product' });
    const job = (await call(f, '/jobs')).jobs[0];
    assert.equal(job.status, 'held');
    assert.equal(job.sourceChanged, true);
    assert.deepEqual((await call(f, '/jobs', undefined, printer)).jobs, []);
    await assert.rejects(release(f, job), failure(409));
});

const readyBatch = f => f.db.batch([
    f.db.prepare(`UPDATE transactions SET details=json_set(details,'$.fulfillmentStatus','ready')
        WHERE json_extract(details,'$.orderId')='ST-PRINT'`),
    productionReadyGuard(f.db, 'ST-PRINT'),
    f.db.prepare('DELETE FROM _production_guards')
]);

test('Ready guard blocks missing or unaccepted shirt jobs and allows fully accepted mixed orders', async t => {
    const f = fixture(t);
    const before = snapshot(f);
    await assert.rejects(readyBatch(f), /atomic batch failed/);
    assert.deepEqual(snapshot(f), before);
    let job = await release(f, await prepare(f));
    job = await progress(f, job, 'printed', { quantity: 10 });
    await assert.rejects(readyBatch(f), /atomic batch failed/);
    job = await qa(f, job, 10, 0);
    await readyBatch(f);
    assert.equal(job.status, 'completed');
    assert.equal(f.db.sqlite.prepare("SELECT json_extract(details,'$.fulfillmentStatus') AS status FROM transactions WHERE id=?").get(SOURCE).status, 'ready');
    assert.equal(f.db.sqlite.prepare('SELECT count(*) AS n FROM _production_guards').get().n, 0);
});

test('Ready guard runs after source writes and rolls back a same-batch variant edit', async t => {
    const f = fixture(t);
    let job = await release(f, await prepare(f));
    job = await progress(f, job, 'printed', { quantity: 10 });
    await qa(f, job, 10, 0);
    const before = snapshot(f);
    await assert.rejects(f.db.batch([
        f.db.prepare("UPDATE transactions SET details=json_set(details,'$.color','White','$.fulfillmentStatus','ready') WHERE id=?").bind(SOURCE),
        productionReadyGuard(f.db, 'ST-PRINT'),
        f.db.prepare('DELETE FROM _production_guards')
    ]), /atomic batch failed/);
    assert.deepEqual(snapshot(f), before);
});

test('Ready guard requires coverage for every nested shirt, including blanks and inferred sizes', async t => {
    const f = fixture(t, { items: [
        { details: { itemName: 'First', quantity: 2, size: 'M', category: 'blanks' } },
        { itemName: 'Second', quantity: 3, size: 'L', category: 'general' },
        { itemName: 'Ball', quantity: 1, category: 'Balls' }
    ] });
    let first = await release(f, await prepare(f, { itemIndex: 0 }));
    first = await progress(f, first, 'printed', { quantity: 2 });
    // Accepted before QA waited for whole packages, while the second shirt line was never queued.
    f.db.sqlite.prepare("UPDATE production_jobs SET pending=0,accepted=required,status='completed' WHERE id=?").run(first.id);
    await assert.rejects(readyBatch(f), /atomic batch failed/);
    let second = await release(f, await prepare(f, { itemIndex: 1 }));
    second = await progress(f, second, 'printed', { quantity: 3 });
    await qa(f, second, 3, 0);
    await readyBatch(f);
});

test('shared member profiles supply queue names without exposing other fields or rewriting audit history', async t => {
    const f = fixture(t);
    let job = await release(f, await prepare(f));
    job = await progress(f, job, 'start');
    assert.equal(job.events[0].actorName, 'Sam');
    f.db.sqlite.prepare("UPDATE member_profiles SET profile=json_set(profile,'$.full_name','Sam Updated') WHERE member_id='printer'").run();
    const current = (await call(f, '/jobs', undefined, printer)).jobs[0];
    assert.equal(current.assignee.name, 'Sam Updated');
    assert.equal(current.events[0].actorName, 'Sam');
    assert.ok(!JSON.stringify(current).includes('PRIVATE PROFILE'));
});

const PUBLIC_PHOTO = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const PRIVATE_PHOTO = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
function media(f) {
    for (const [id, visibility] of [[PUBLIC_PHOTO, 'public'], [PRIVATE_PHOTO, 'private']]) {
        f.db.sqlite.prepare(`INSERT INTO media_objects(id,object_key,visibility,content_type,byte_size,sha256)
            VALUES (?,?,?,'image/png',1,'hash')`).run(id, `${visibility}/${id}`, visibility);
    }
}
function shirtOrder(f, id, orderId, details = {}) {
    f.db.sqlite.prepare('INSERT OR IGNORE INTO orders(id) VALUES (?)').run(orderId);
    f.db.sqlite.prepare(`INSERT INTO transactions(id,type,category,amount,date,details,order_id)
        VALUES (?,'sale','Shirts','500','2026-09-17T00:00:00Z',?,?)`).run(id, JSON.stringify({
        orderId, itemName: 'Club shirt', quantity: 2, brand: 'Sypik', size: 'L', color: 'White', status: 'paid',
        customerName: 'PRIVATE CUSTOMER', ...details }), orderId);
}
const lineOf = source => ({ sourceId: source.sourceId, itemIndex: source.itemIndex, expectedSourceToken: source.sourceToken });

test('jobs snapshot only public product photos, and staff see the photo but never a private file', async t => {
    const f = fixture(t, { imageUrl: `/api/media/objects/${PUBLIC_PHOTO}` });
    media(f);
    const THIRD = '00000000-0000-4000-8000-000000000003';
    shirtOrder(f, THIRD, 'ST-RECEIPT', { imageUrl: `/api/media/objects/${PRIVATE_PHOTO}` });
    const { sources } = await call(f, '/sources');
    assert.equal(sources.find(source => source.sourceId === SOURCE).designImageUrl, `/api/media/objects/${PUBLIC_PHOTO}`);
    assert.equal(sources.find(source => source.sourceId === THIRD).designImageUrl, null);
    const job = await release(f, await prepare(f));
    assert.equal(job.designImageUrl, `/api/media/objects/${PUBLIC_PHOTO}`);
    const staff = (await call(f, '/jobs', undefined, printer)).jobs[0];
    assert.equal(staff.designImageUrl, `/api/media/objects/${PUBLIC_PHOTO}`);
    const privateJob = await prepare(f, { sourceId: THIRD });
    assert.equal(privateJob.designImageUrl, null);
    assert.equal(f.db.sqlite.prepare('SELECT design_image_id FROM production_jobs WHERE id=?').get(privateJob.id).design_image_id, null);
    // A changed photo on the order after preparing does not alter the job's snapshot.
    changeSource(f, { imageUrl: '' });
    assert.equal((await call(f, '/jobs', undefined, printer)).jobs[0].designImageUrl, `/api/media/objects/${PUBLIC_PHOTO}`);
});

test('nested lines use the item photo, never another product photo from the order', async t => {
    const f = fixture(t, { imageUrl: `/api/media/objects/${PUBLIC_PHOTO}`, items: [
        { name: 'Own photo', category: 'shirts', size: 'M', quantity: 1, imageUrl: `/api/media/objects/${PUBLIC_PHOTO}` },
        { details: { name: 'External photo', category: 'shirts', size: 'L', quantity: 1, imageUrl: 'https://example.invalid/x.png' } },
        { name: 'No photo', category: 'shirts', size: 'S', quantity: 1 }
    ] });
    media(f);
    const { sources } = await call(f, '/sources');
    const photos = sources.filter(source => source.sourceId === SOURCE).sort((a, b) => a.itemIndex - b.itemIndex).map(source => source.designImageUrl);
    assert.deepEqual(photos, [`/api/media/objects/${PUBLIC_PHOTO}`, null, `/api/media/objects/${PUBLIC_PHOTO}`]);
});

test('batch prepare creates several jobs for one employee atomically, with order references for the owner', async t => {
    const f = fixture(t);
    media(f);
    const THIRD = '00000000-0000-4000-8000-000000000003';
    shirtOrder(f, THIRD, 'ST-OTHER', { imageUrl: `/api/media/objects/${PUBLIC_PHOTO}` });
    const { sources } = await call(f, '/sources');
    const lines = sources.map(lineOf);
    assert.equal(lines.length, 2);
    const body = { lines, assigneeId: printer.id, instructions: 'Front print only.', requestId: requestId() };
    await assert.rejects(call(f, '/jobs/batch', body, printer), failure(403));
    await assert.rejects(call(f, '/jobs/batch', { ...body, lines: [lines[0], lines[0]] }), failure(400));
    await assert.rejects(call(f, '/jobs/batch', { ...body, lines: [] }), failure(400));
    await assert.rejects(call(f, '/jobs/batch', { ...body, artworkReady: true }), failure(400));
    const result = await call(f, '/jobs/batch', body);
    assert.equal(result.jobs.length, 2);
    assert.deepEqual(result.jobs.map(job => job.status), ['draft', 'draft']);
    assert.deepEqual(new Set(result.jobs.map(job => job.orderId)), new Set(['ST-PRINT', 'ST-OTHER']));
    assert.ok(result.jobs.every(job => job.assignee.id === printer.id && job.instructions === 'Front print only.'));
    assert.equal(result.jobs.find(job => job.orderId === 'ST-OTHER').designImageUrl, `/api/media/objects/${PUBLIC_PHOTO}`);
    assert.equal(f.db.sqlite.prepare("SELECT count(*) AS n FROM production_events WHERE action='prepared'").get().n, 2);
    assert.deepEqual((await call(f, '/jobs', undefined, printer)).jobs, [], 'drafts stay hidden from staff');
    const before = snapshot(f);
    assert.deepEqual(await call(f, '/jobs/batch', body), result, 'replay returns the saved receipt');
    assert.deepEqual(snapshot(f), before);
    await assert.rejects(call(f, '/jobs/batch', { ...body, requestId: requestId() }), failure(409));
    assert.deepEqual(snapshot(f), before);
});

test('batch prepare rejects the whole batch when any line is stale or the employee is inactive', async t => {
    const f = fixture(t);
    const THIRD = '00000000-0000-4000-8000-000000000003';
    shirtOrder(f, THIRD, 'ST-OTHER');
    const lines = (await call(f, '/sources')).sources.map(lineOf);
    const before = snapshot(f);
    const stale = lines.map((line, index) => index ? { ...line, expectedSourceToken: 'stale' } : line);
    await assert.rejects(call(f, '/jobs/batch', { lines: stale, assigneeId: printer.id, requestId: requestId() }), failure(409));
    f.db.beforeBatch = () => { changeSource(f, { size: 'XL' }, THIRD); };
    await assert.rejects(call(f, '/jobs/batch', { lines, assigneeId: printer.id, requestId: requestId() }), failure(409));
    changeSource(f, { size: 'L' }, THIRD);
    f.db.sqlite.exec("UPDATE members SET active=0 WHERE id='printer'");
    await assert.rejects(call(f, '/jobs/batch', { lines, assigneeId: printer.id, requestId: requestId() }), failure(403));
    assert.equal(f.db.sqlite.prepare('SELECT count(*) AS n FROM production_jobs').get().n, 0);
    assert.equal(f.db.sqlite.prepare('SELECT count(*) AS n FROM production_events').get().n, 0);
    assert.deepEqual(snapshot(f).orders, before.orders);
});

test('batch prepare and release moves every chosen order to in progress in one save', async t => {
    const f = fixture(t);
    const THIRD = '00000000-0000-4000-8000-000000000003';
    shirtOrder(f, THIRD, 'ST-OTHER');
    const lines = (await call(f, '/sources')).sources.map(lineOf);
    await assert.rejects(call(f, '/jobs/batch', { lines, assigneeId: printer.id, release: true, artworkReady: true, requestId: requestId() }), failure(400));
    const result = await call(f, '/jobs/batch', { lines, assigneeId: printer.id, release: true, artworkReady: true, blanksReady: true, requestId: requestId() });
    assert.deepEqual(result.jobs.map(job => job.status), ['released', 'released']);
    assert.ok(result.jobs.every(job => job.releasedAt));
    for (const id of [SOURCE, THIRD]) {
        assert.equal(JSON.parse(f.db.sqlite.prepare('SELECT details FROM transactions WHERE id=?').get(id).details).fulfillmentStatus, 'in_progress');
    }
    assert.equal(JSON.parse(f.db.sqlite.prepare('SELECT details FROM transactions WHERE id=?').get(SECOND).details).fulfillmentStatus, 'in_progress');
    assert.deepEqual(f.db.sqlite.prepare("SELECT id,version FROM orders WHERE id IN ('ST-PRINT','ST-OTHER') ORDER BY id").all().map(row => ({ ...row })),
        [{ id: 'ST-OTHER', version: 1 }, { id: 'ST-PRINT', version: 1 }]);
    assert.equal(f.db.sqlite.prepare("SELECT count(*) AS n FROM production_events WHERE action='release'").get().n, 2);
    assert.equal(f.db.sqlite.prepare('SELECT count(*) AS n FROM production_jobs WHERE source_changed=1').get().n, 0, 'release must not self-hold');
    const staff = (await call(f, '/jobs', undefined, printer)).jobs;
    assert.equal(staff.length, 2);
    assert.deepEqual(staff.map(job => job.customerName), ['PRIVATE CUSTOMER', 'PRIVATE CUSTOMER']);
    const encoded = JSON.stringify(staff.map(({ customerName, ...job }) => job)).toLowerCase();
    for (const forbidden of ['private', 'customer', 'orderid', 'sourceid', 'st-print', 'st-other']) assert.ok(!encoded.includes(forbidden), forbidden);
});

test('staff see a plain LBC booking code for the package label, never the tracking number, and saving it never holds the job', async t => {
    const f = fixture(t);
    let job = await prepare(f);
    job = await release(f, job);
    const staffJob = async () => (await call(f, '/jobs', undefined, printer)).jobs[0];
    assert.equal((await staffJob()).bookingNumber, null);
    for (const [value, expected] of [
        ['123456789012', '123456789012'],
        ['  BK 2026-0001  ', 'BK 2026-0001'],
        ['AB12', 'AB12'],
        ['https://www.lbcexpress.com/track/?tracking_no=123456789012', null],
        ['0917 123 4567 / PRIVATE ADDRESS', null],
        ['123', null],
        ['x'.repeat(41), null],
        ['1234\n5678', null],
        [12345678, null],
        ['', null]
    ]) {
        changeSource(f, { bookingNumber: value });
        assert.equal((await staffJob()).bookingNumber, expected, JSON.stringify(value));
    }
    // LBC's later tracking number is the customer's: staff never receive it, in any form.
    changeSource(f, { bookingNumber: 'BK-2026-0001', trackingNumber: '987654321098' });
    const both = await staffJob();
    assert.equal(both.bookingNumber, 'BK-2026-0001');
    assert.ok(!Object.hasOwn(both, 'trackingNumber'));
    assert.ok(!JSON.stringify(both).includes('987654321098'));
    // A booking number is not a physical line change: the job keeps printing, untouched.
    const stored = f.db.sqlite.prepare('SELECT status,source_changed,version FROM production_jobs WHERE id=?').get(job.id);
    assert.deepEqual({ ...stored }, { status: 'released', source_changed: 0, version: job.version });
    assert.equal(f.db.sqlite.prepare("SELECT count(*) AS n FROM production_events WHERE action IN ('source_changed','source_deleted')").get().n, 0);
    // Printing continues and the corrected code reaches the printer live.
    await progress(f, job, 'start');
    changeSource(f, { bookingNumber: 'BK-2026-0002' });
    const current = await staffJob();
    assert.equal(current.bookingNumber, 'BK-2026-0002');
    assert.equal(current.status, 'printing');
    // Only the name and the booking code describe the order; nothing else about the buyer or the order.
    const { customerName, bookingNumber, ...rest } = current;
    const encoded = JSON.stringify(rest).toLowerCase();
    for (const forbidden of ['private', 'st-print', 'contact', 'address', 'shipping', 'amount', 'receipt', 'tracking', '987654321098']) {
        assert.ok(!encoded.includes(forbidden), forbidden);
    }
    // Another employee sees nothing.
    assert.deepEqual((await call(f, '/jobs', undefined, other)).jobs, []);
});

test('staff see the current customer name, legacy customer field, or null, and nothing else about the buyer', async t => {
    const f = fixture(t, { customerName: '  Juan Dela Cruz  ' });
    const THIRD = '00000000-0000-4000-8000-000000000003';
    const FOURTH = '00000000-0000-4000-8000-000000000004';
    shirtOrder(f, THIRD, 'ST-LEGACY', { customerName: undefined, customer: 'Maria Santos' });
    shirtOrder(f, FOURTH, 'ST-NONAME', { customerName: '' });
    const lines = (await call(f, '/sources')).sources.map(lineOf);
    await call(f, '/jobs/batch', { lines, assigneeId: printer.id, release: true, artworkReady: true, blanksReady: true, requestId: requestId() });
    const jobs = (await call(f, '/jobs', undefined, printer)).jobs;
    assert.equal(jobs.find(job => job.designName === 'Court shirt').customerName, 'Juan Dela Cruz');
    assert.deepEqual(jobs.filter(job => job.designName === 'Club shirt').map(job => job.customerName ?? '').sort(), ['', 'Maria Santos']);
    // A corrected name on the order reaches the printer without re-preparing the job.
    changeSource(f, { customerName: 'Juan P. Dela Cruz' });
    const updated = (await call(f, '/jobs', undefined, printer)).jobs.find(job => job.designName === 'Court shirt');
    assert.equal(updated.customerName, 'Juan P. Dela Cruz');
});

test('batch prepare keeps only a high per-request safety ceiling, checked before any database read', async t => {
    const f = fixture(t);
    assert.equal(MAX_BATCH_JOBS, 100);
    const lines = Array.from({ length: MAX_BATCH_JOBS + 1 }, (_, index) => ({
        sourceId: `00000000-0000-4000-8000-${String(index + 10).padStart(12, '0')}`, expectedSourceToken: 'x' }));
    const before = snapshot(f);
    await assert.rejects(call(f, '/jobs/batch', { lines, assigneeId: printer.id, requestId: requestId() }), failure(400));
    assert.deepEqual(snapshot(f), before);
});

test('batch prepare and release takes 51 lines in one atomic save (the old 30-line cap is gone)', async t => {
    const f = fixture(t);
    // 50 more shirt orders plus the fixture's own shirt line: the backlog the owner reported.
    const ids = Array.from({ length: 50 }, (_, index) => `00000000-0000-4000-8000-${String(index + 100).padStart(12, '0')}`);
    ids.forEach((id, index) => shirtOrder(f, id, `ST-BULK-${index}`));
    const sources = [];
    let offset = 0;
    do {
        const page = await call(f, `/sources${offset ? `?offset=${offset}` : ''}`);
        sources.push(...page.sources);
        offset = page.nextOffset;
    } while (offset != null);
    const lines = sources.map(lineOf);
    assert.equal(lines.length, 51);
    const result = await call(f, '/jobs/batch', { lines, assigneeId: printer.id, release: true, artworkReady: true, blanksReady: true, requestId: requestId() });
    assert.equal(result.jobs.length, 51);
    assert.ok(result.jobs.every(job => job.status === 'released' && job.releasedAt));
    assert.equal(f.db.sqlite.prepare('SELECT count(*) AS n FROM production_jobs').get().n, 51);
    assert.equal(f.db.sqlite.prepare("SELECT count(*) AS n FROM production_events WHERE action='prepared'").get().n, 51);
    assert.equal(f.db.sqlite.prepare("SELECT count(*) AS n FROM production_events WHERE action='release'").get().n, 51);
    assert.equal(f.db.sqlite.prepare('SELECT count(*) AS n FROM production_request_receipts').get().n, 1);
    assert.equal(f.db.sqlite.prepare("SELECT count(*) AS n FROM transactions WHERE type='sale' AND json_extract(details,'$.fulfillmentStatus')<>'in_progress'").get().n, 0);
    const staff = [];
    offset = 0;
    do {
        const page = await call(f, `/jobs${offset ? `?offset=${offset}` : ''}`, undefined, printer);
        staff.push(...page.jobs);
        offset = page.nextOffset;
    } while (offset != null);
    assert.equal(new Set(staff.map(job => job.id)).size, 51);
});

test('jobs list first in, first out by order date for owner and staff, with accepted jobs last', async t => {
    const f = fixture(t);
    const order = (id, orderId, date) => {
        f.db.sqlite.prepare('INSERT OR IGNORE INTO orders(id) VALUES (?)').run(orderId);
        f.db.sqlite.prepare(`INSERT INTO transactions(id,type,category,amount,date,details,order_id)
            VALUES (?,'sale','Shirts','500',?,?,?)`).run(id, date, JSON.stringify({ orderId, itemName: `Shirt ${orderId}`,
            quantity: 1, size: 'M', status: 'paid', customerName: orderId }), orderId);
    };
    const NEWEST = '00000000-0000-4000-8000-000000000011';
    const OLDEST = '00000000-0000-4000-8000-000000000012';
    const MIDDLE = '00000000-0000-4000-8000-000000000013';
    order(NEWEST, 'ST-NEW', '2026-10-12T00:00:00Z');
    order(OLDEST, 'ST-OLD', '2026-08-01T00:00:00Z');
    order(MIDDLE, 'ST-MID', '2026-10-01T00:00:00Z');
    const sources = (await call(f, '/sources')).sources;
    const prepareFor = async id => (await call(f, '/jobs/batch', { lines: sources.filter(source => source.sourceId === id).map(lineOf),
        assigneeId: printer.id, release: true, artworkReady: true, blanksReady: true, requestId: requestId() })).jobs[0];
    await prepareFor(NEWEST);
    let oldest = await prepareFor(OLDEST);
    await prepareFor(MIDDLE);
    await prepareFor(SOURCE);
    const ownerOrder = (await call(f)).jobs.map(job => job.orderId);
    assert.deepEqual(ownerOrder, ['ST-OLD', 'ST-PRINT', 'ST-MID', 'ST-NEW']);
    assert.deepEqual((await call(f, '/jobs', undefined, printer)).jobs.map(job => job.customerName), ['ST-OLD', 'PRIVATE CUSTOMER', 'ST-MID', 'ST-NEW']);
    oldest = await progress(f, oldest, 'printed', { quantity: 1 });
    await qa(f, oldest, 1, 0);
    const acceptedAt = f.db.sqlite.prepare("SELECT created_at FROM production_events WHERE job_id=? AND action='qa'").get(oldest.id).created_at;
    // Later activity can push QA out of the 100 events returned with the job.
    f.db.sqlite.prepare(`WITH RECURSIVE seq(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM seq WHERE n<100)
        INSERT INTO production_events(job_id,actor_name,action,version,created_at)
        SELECT ?,'Owner','kept',n,'2030-01-01T00:00:00.000Z' FROM seq`).run(oldest.id);
    assert.deepEqual((await call(f)).jobs.map(job => job.orderId), ['ST-PRINT', 'ST-MID', 'ST-NEW', 'ST-OLD'], 'accepted jobs move below unfinished work');
    const staffJobs = (await call(f, '/jobs', undefined, printer)).jobs;
    const completed = staffJobs.find(job => job.id === oldest.id);
    assert.ok(completed.events.every(event => event.action !== 'qa'));
    assert.equal(completed.acceptedAt, acceptedAt, 'date comes from acceptance rather than later activity');
    assert.ok(staffJobs.every(job => !('date' in job) && !('orderDate' in job)), 'the order date is a sort key only');
});

test('the 0011 backfill attaches exactly the photo a newly prepared job gets, and nothing private', async t => {
    const f = fixture(t, { imageUrl: `/api/media/objects/${PUBLIC_PHOTO}`, items: [
        { name: 'Own photo', category: 'shirts', size: 'M', quantity: 1, imageUrl: `https://www.sportstechph.store/api/media/objects/${PUBLIC_PHOTO}` },
        { details: { name: 'External photo', category: 'shirts', size: 'L', quantity: 1, imageUrl: 'https://example.invalid/x.png' } },
        { name: 'Parent photo', category: 'shirts', size: 'S', quantity: 1 },
        { details: { name: 'Nested photo', category: 'shirts', size: 'XL', quantity: 1, imageUrl: `/api/media/objects/${PUBLIC_PHOTO.toUpperCase()}` } }
    ] });
    media(f);
    const RECEIPT = '00000000-0000-4000-8000-000000000003';
    shirtOrder(f, RECEIPT, 'ST-RECEIPT', { imageUrl: `/api/media/objects/${PRIVATE_PHOTO}` });
    const lines = (await call(f, '/sources')).sources.map(lineOf);
    assert.equal(lines.length, 5);
    await call(f, '/jobs/batch', { lines, assigneeId: printer.id, requestId: requestId() });
    const read = () => f.db.sqlite.prepare('SELECT id,design_image_id,version,updated_at FROM production_jobs ORDER BY id').all().map(row => ({ ...row }));
    const prepared = read();
    assert.deepEqual(prepared.map(row => row.design_image_id === null).sort(), [false, false, false, true, true]);
    f.db.sqlite.exec('UPDATE production_jobs SET design_image_id=NULL');
    const backfill = readFileSync(new URL('0011_backfill_design_photos.sql', directory), 'utf8');
    f.db.sqlite.exec(backfill);
    assert.deepEqual(read(), prepared);
    f.db.sqlite.exec(backfill);
    assert.deepEqual(read(), prepared, 'safe to re-run');
});

const acceptAllBody = jobs => ({ jobs: jobs.map(job => ({ id: job.id, expectedVersion: job.version, accepted: job.awaitingQA })), requestId: requestId() });
// Two orders, each a whole printed package: ST-PRINT (10 shirts, plus a ball) and ST-OTHER (2).
// sendBack sends that many of the 10 back for reprinting first, so they stay awaiting rework.
async function twoPrintedJobs(f, sendBack = 0) {
    const THIRD = '00000000-0000-4000-8000-000000000003';
    shirtOrder(f, THIRD, 'ST-OTHER');
    const lines = (await call(f, '/sources')).sources.map(lineOf);
    const released = (await call(f, '/jobs/batch', { lines, assigneeId: printer.id, release: true, artworkReady: true, blanksReady: true, requestId: requestId() })).jobs;
    let big = await progress(f, released.find(job => job.required === 10), 'printed', { quantity: 10 });
    if (sendBack) big = await qa(f, big, 0, sendBack);
    return [big, await progress(f, released.find(job => job.required === 2), 'printed', { quantity: 2 })];
}
const comparable = f => ({
    jobs: f.db.sqlite.prepare('SELECT required,pending,accepted,rejected,rework,status,version,source_changed FROM production_jobs ORDER BY required').all().map(row => ({ ...row })),
    qa: f.db.sqlite.prepare(`SELECT j.required,e.actor_id,e.actor_name,e.action,e.quantity,e.accepted,e.rejected,e.note,e.version,e.operator_id
        FROM production_events e JOIN production_jobs j ON j.id=e.job_id WHERE e.action='qa' ORDER BY j.required`).all().map(row => ({ ...row })),
    credits: f.db.sqlite.prepare('SELECT operator_id,sum(shirts) AS shirts FROM print_wallet_credits GROUP BY operator_id').all().map(row => ({ ...row }))
});

test('accept all QA records exactly what single full acceptances record, including wallet credit', async t => {
    const single = fixture(t);
    for (const job of await twoPrintedJobs(single, 6)) await qa(single, job, job.awaitingQA, 0);
    const bulk = fixture(t);
    const printed = await twoPrintedJobs(bulk, 6);
    const result = await call(bulk, '/qa', acceptAllBody(printed));
    assert.deepEqual(result.jobs.map(job => [job.required, job.accepted, job.awaitingQA, job.status]), [[10, 4, 0, 'released'], [2, 2, 0, 'completed']]);
    assert.ok(result.jobs.every(job => job.orderId && job.customerName), 'owner payload');
    assert.deepEqual(comparable(bulk), comparable(single));
    assert.deepEqual(comparable(bulk).credits, [{ operator_id: printer.id, shirts: 6 }]);
});

test('accept all QA is owner-only, idempotent and all-or-nothing when anything changed', async t => {
    const f = fixture(t);
    const printed = await twoPrintedJobs(f);
    const body = acceptAllBody(printed);
    const before = snapshot(f);
    await assert.rejects(call(f, '/qa', body, printer), failure(403));
    for (const bad of [{ ...body, jobs: [] }, { ...body, jobs: [body.jobs[0], body.jobs[0]] },
        { ...body, jobs: [{ ...body.jobs[0], accepted: 0 }] }, { ...body, jobs: [{ ...body.jobs[0], note: 'x' }] },
        { ...body, jobs: Array.from({ length: 101 }, (_, index) => ({ id: `job-${index}`, expectedVersion: 1, accepted: 1 })) }]) {
        await assert.rejects(call(f, '/qa', { ...bad, requestId: requestId() }), failure(400));
    }
    // A shirt was sent back since the owner loaded the list: the counts no longer match.
    const big = await qa(f, printed[0], 0, 1);
    const changed = snapshot(f);
    await assert.rejects(call(f, '/qa', body), failure(409));
    assert.deepEqual(snapshot(f), changed);
    await progress(f, big, 'printed', { quantity: 1 });
    const fresh = (await call(f)).jobs.filter(job => job.awaitingQA > 0);
    const saved = acceptAllBody(fresh);
    const result = await call(f, '/qa', saved);
    assert.deepEqual(result.jobs.map(job => job.accepted).sort((a, b) => a - b), [2, 10]);
    const after = snapshot(f);
    assert.deepEqual(await call(f, '/qa', saved), result, 'replay returns the saved receipt');
    assert.deepEqual(snapshot(f), after);
    await assert.rejects(call(f, '/qa', { ...saved, requestId: requestId() }), failure(409), 'nothing is awaiting QA any more');
    assert.deepEqual(snapshot(f), after);
    assert.notDeepEqual(before, after);
});

test('accept all QA keeps held jobs held, and refuses the whole batch if an order line changed', async t => {
    const f = fixture(t);
    let [big] = await twoPrintedJobs(f, 6);
    big = (await call(f, `/jobs/${big.id}/hold`, { expectedVersion: big.version, requestId: requestId(), note: 'Check ink first.' })).job;
    const result = await call(f, '/qa', acceptAllBody([big]));
    assert.deepEqual([result.jobs[0].status, result.jobs[0].accepted, result.jobs[0].awaitingQA], ['held', 4, 0]);

    const g = fixture(t);
    await twoPrintedJobs(g);
    const listed = (await call(g)).jobs.filter(job => job.awaitingQA > 0);
    changeSource(g, { size: 'XL' });
    assert.equal((await call(g)).jobs.find(job => job.required === 10).sourceChanged, true);
    const before = snapshot(g);
    await assert.rejects(call(g, '/qa', acceptAllBody(listed)), failure(409));
    assert.deepEqual(snapshot(g), before);
});

// Owner "Release selected" (owner request 2026-12-01): one prepared job in each of two orders.
const releaseAllBody = (jobs, extra = {}) => ({ jobs: jobs.map(job => ({ id: job.id, expectedVersion: job.version })),
    artworkReady: true, blanksReady: true, requestId: requestId(), ...extra });
async function twoDrafts(f) {
    shirtOrder(f, '00000000-0000-4000-8000-000000000003', 'ST-OTHER');
    const lines = (await call(f, '/sources')).sources.map(lineOf);
    return (await call(f, '/jobs/batch', { lines, assigneeId: printer.id, requestId: requestId() })).jobs;
}
const tableRows = (f, sql) => f.db.sqlite.prepare(sql).all().map(row => ({ ...row }));
const releasedState = f => ({
    jobs: tableRows(f, 'SELECT order_id,required,status,version,source_changed,assignee_id,released_at IS NOT NULL AS released FROM production_jobs ORDER BY order_id'),
    events: tableRows(f, `SELECT j.order_id,e.actor_id,e.actor_name,e.action,e.quantity,e.accepted,e.rejected,e.note,e.version,e.operator_id
        FROM production_events e JOIN production_jobs j ON j.id=e.job_id ORDER BY j.order_id,e.id`),
    orders: tableRows(f, 'SELECT id,version FROM orders ORDER BY id'),
    fulfillment: tableRows(f, "SELECT id,json_extract(details,'$.fulfillmentStatus') AS status FROM transactions ORDER BY id")
});

test('releasing several prepared jobs records exactly what releasing each one does', async t => {
    const single = fixture(t);
    for (const job of await twoDrafts(single)) await release(single, job);
    const bulk = fixture(t);
    const drafts = await twoDrafts(bulk);
    const result = await call(bulk, '/release', releaseAllBody(drafts));
    assert.deepEqual(result.jobs.map(job => [job.id, job.status]), drafts.map(job => [job.id, 'released']));
    assert.ok(result.jobs.every(job => job.releasedAt && job.orderId && job.customerName), 'owner payload');
    assert.equal(result.orders, 2);
    const state = releasedState(bulk);
    assert.deepEqual(state, releasedState(single));
    assert.deepEqual(state.events.map(event => event.action), ['prepared', 'release', 'prepared', 'release']);
    assert.ok(state.fulfillment.every(row => row.status === 'in_progress'), 'every row of both orders is in progress');
    assert.deepEqual(state.orders.map(order => order.version), [1, 1]);
    assert.equal(tableRows(bulk, 'SELECT id FROM production_jobs WHERE source_changed=1').length, 0, 'release must not self-hold');
    assert.equal((await call(bulk, '/jobs', undefined, printer)).jobs.length, 2, 'the employee sees them now');
});

test('releasing several can hand every chosen job to another active print operator, never anyone else', async t => {
    const f = fixture(t);
    const drafts = await twoDrafts(f);
    const before = snapshot(f);
    for (const assigneeId of ['reseller', owner.id, 'nobody']) {
        await assert.rejects(call(f, '/release', releaseAllBody(drafts, { assigneeId })), failure(403));
    }
    assert.deepEqual(snapshot(f), before);
    const result = await call(f, '/release', releaseAllBody(drafts, { assigneeId: other.id }));
    assert.deepEqual(result.jobs.map(job => job.assignee.id), [other.id, other.id]);
    assert.equal((await call(f, '/jobs', undefined, other)).jobs.length, 2);
    assert.deepEqual((await call(f, '/jobs', undefined, printer)).jobs, []);
});

test('releasing several is owner-only, validated, idempotent and releases nothing if any job changed', async t => {
    const f = fixture(t);
    const drafts = await twoDrafts(f);
    const body = releaseAllBody(drafts);
    const item = body.jobs[0];
    const before = snapshot(f);
    await assert.rejects(call(f, '/release', body, printer), failure(403));
    const { artworkReady, ...unconfirmed } = body;
    for (const bad of [{ ...body, jobs: [] }, { ...body, jobs: 'all' }, { ...body, jobs: [item, item] }, { ...body, jobs: [{ ...item, note: 'x' }] },
        { ...body, jobs: [{ id: item.id }] }, { ...body, blanksReady: false }, unconfirmed, { ...body, release: true },
        { ...body, jobs: Array.from({ length: MAX_BATCH_JOBS + 1 }, (_, index) => ({ id: `job-${index}`, expectedVersion: 1 })) }]) {
        await assert.rejects(call(f, '/release', { ...bad, requestId: requestId() }), failure(400));
    }
    assert.deepEqual(snapshot(f), before);
    // One job was released on its own card since the owner loaded the list.
    await release(f, drafts[0]);
    const changed = snapshot(f);
    await assert.rejects(call(f, '/release', body), failure(409));
    assert.deepEqual(snapshot(f), changed);
    const fresh = (await call(f)).jobs.filter(job => job.status === 'draft');
    assert.deepEqual(fresh.map(job => job.id), [drafts[1].id]);
    const saved = releaseAllBody(fresh);
    const result = await call(f, '/release', saved);
    assert.equal(result.jobs[0].status, 'released');
    const after = snapshot(f);
    assert.deepEqual(await call(f, '/release', saved), result, 'replay returns the saved receipt');
    assert.deepEqual(snapshot(f), after);
    await assert.rejects(call(f, '/release', { ...saved, requestId: requestId() }), failure(409), 'nothing is prepared any more');
    assert.deepEqual(snapshot(f), after);
});

test('releasing several refuses the whole batch when a job was held, its shirt changed, its order closed or its employee left', async t => {
    for (const [status, change] of [
        [409, (f, [job]) => call(f, `/jobs/${job.id}/hold`, { expectedVersion: job.version, requestId: requestId(), note: 'Check ink first.' })],
        [409, f => changeSource(f, { size: 'XL' })],
        [409, f => changeSource(f, { status: 'cancelled' })],
        [403, f => f.db.sqlite.exec("UPDATE members SET active=0 WHERE id='printer'")]
    ]) {
        const f = fixture(t);
        const drafts = await twoDrafts(f);
        const body = releaseAllBody(drafts);
        await change(f, drafts);
        const before = snapshot(f);
        await assert.rejects(call(f, '/release', body), failure(status));
        assert.deepEqual(snapshot(f), before);
    }
});

const fulfillment = (f, id) => JSON.parse(f.db.sqlite.prepare('SELECT details FROM transactions WHERE id=?').get(id).details).fulfillmentStatus;
const orderVersion = (f, id) => f.db.sqlite.prepare('SELECT version FROM orders WHERE id=?').get(id).version;
const qaCall = (f, job, accepted, rejected = 0) => call(f, `/jobs/${job.id}/qa`, { expectedVersion: job.version, requestId: requestId(),
    accepted, rejected, ...(rejected ? { note: 'Align the print again.' } : {}) });

test('QA that accepts the last shirt moves the whole order to Ready in the same save', async t => {
    const f = fixture(t);
    let job = await release(f, await prepare(f));
    assert.deepEqual([fulfillment(f, SOURCE), fulfillment(f, SECOND)], ['in_progress', 'in_progress']);
    const before = orderVersion(f, 'ST-PRINT');
    job = await progress(f, job, 'printed', { quantity: 10 });
    let result = await qaCall(f, job, 5, 1);
    assert.equal(result.orderReady, false);
    assert.equal(fulfillment(f, SOURCE), 'in_progress');
    assert.equal(orderVersion(f, 'ST-PRINT'), before);
    result = await qaCall(f, result.job, 4);
    assert.equal(result.orderReady, false, 'one shirt is still in rework');
    let reprint = await progress(f, result.job, 'printed', { quantity: 1 });
    result = await qaCall(f, reprint, 1);
    assert.equal(result.orderReady, true);
    assert.equal(result.job.status, 'completed');
    assert.deepEqual([fulfillment(f, SOURCE), fulfillment(f, SECOND)], ['ready', 'ready'], 'non-shirt rows of the order move too');
    assert.equal(orderVersion(f, 'ST-PRINT'), before + 1);
    const details = JSON.parse(f.db.sqlite.prepare('SELECT details FROM transactions WHERE id=?').get(SOURCE).details);
    assert.equal(details.status, 'paid', 'payment status is untouched');
    const row = f.db.sqlite.prepare('SELECT status,source_changed FROM production_jobs WHERE id=?').get(job.id);
    assert.deepEqual({ ...row }, { status: 'completed', source_changed: 0 }, 'Ready never holds the job');
    assert.equal(f.db.sqlite.prepare("SELECT count(*) AS n FROM production_events WHERE action IN ('source_changed','source_deleted')").get().n, 0);
});

test('an order stays open until every shirt line is accepted, and closed orders are never changed', async t => {
    const f = fixture(t);
    const THIRD = '00000000-0000-4000-8000-000000000003';
    shirtOrder(f, THIRD, 'ST-PRINT');
    let first = await progress(f, await release(f, await prepare(f)), 'printed', { quantity: 10 });
    let second = await progress(f, await release(f, await prepare(f, { sourceId: THIRD })), 'printed', { quantity: 2 });
    let result = await qaCall(f, first, 10);
    assert.equal(result.orderReady, false, 'the second shirt line is not accepted yet');
    assert.deepEqual([fulfillment(f, SOURCE), fulfillment(f, THIRD)], ['in_progress', 'in_progress']);
    result = await qaCall(f, second, 2);
    assert.equal(result.orderReady, true);
    assert.deepEqual([fulfillment(f, SOURCE), fulfillment(f, SECOND), fulfillment(f, THIRD)], ['ready', 'ready', 'ready']);

    const g = fixture(t);
    const job = await progress(g, await release(g, await prepare(g)), 'printed', { quantity: 10 });
    changeSource(g, { fulfillmentStatus: 'cancelled' }, SECOND);
    result = await qaCall(g, job, 10);
    assert.equal(result.orderReady, false);
    assert.deepEqual([fulfillment(g, SOURCE), fulfillment(g, SECOND)], ['in_progress', 'cancelled']);
});

test('accept all moves completed orders to Ready exactly like single QA does', async t => {
    const f = fixture(t);
    const printed = await twoPrintedJobs(f, 1);
    const result = await call(f, '/qa', acceptAllBody(printed));
    assert.equal(result.readyOrders, 1);
    assert.equal(fulfillment(f, SOURCE), 'in_progress', '9 of 10 accepted; 1 is being reprinted');
    assert.equal(fulfillment(f, '00000000-0000-4000-8000-000000000003'), 'ready');
    const statuses = g => ({
        rows: g.db.sqlite.prepare("SELECT id,json_extract(details,'$.fulfillmentStatus') AS s FROM transactions ORDER BY id").all().map(row => ({ ...row })),
        orders: g.db.sqlite.prepare('SELECT id,version FROM orders ORDER BY id').all().map(row => ({ ...row }))
    });
    const single = fixture(t);
    for (const job of await twoPrintedJobs(single, 1)) await qa(single, job, job.awaitingQA, 0);
    assert.deepEqual(statuses(f), statuses(single));
});

test('the 0014 backfill moves exactly the orders the Worker would, and is safe to re-run', async t => {
    const f = fixture(t);
    const OTHER = '00000000-0000-4000-8000-000000000003';
    await twoPrintedJobs(f);
    const fresh = (await call(f)).jobs.filter(job => job.awaitingQA > 0);
    await call(f, '/qa', acceptAllBody(fresh));
    const NEW = '00000000-0000-4000-8000-000000000004';
    shirtOrder(f, NEW, 'ST-NEW');
    await release(f, await prepare(f, { sourceId: NEW }));
    const read = () => ({
        rows: f.db.sqlite.prepare("SELECT id,json_extract(details,'$.fulfillmentStatus') AS s FROM transactions ORDER BY id").all().map(row => ({ ...row })),
        orders: f.db.sqlite.prepare('SELECT id,version FROM orders ORDER BY id').all().map(row => ({ ...row }))
    });
    const worker = read();
    assert.deepEqual(worker.rows.map(row => row.s), ['ready', 'ready', 'ready', 'in_progress']);
    const reset = () => {
        f.db.sqlite.exec(`UPDATE transactions SET details=json_set(details,'$.fulfillmentStatus','in_progress')
            WHERE json_extract(details,'$.fulfillmentStatus')='ready'`);
        f.db.sqlite.exec("UPDATE orders SET version=version-1 WHERE id IN ('ST-PRINT','ST-OTHER')");
    };
    const backfill = readFileSync(new URL('0014_ready_after_qa.sql', directory), 'utf8');
    reset();
    f.db.sqlite.exec(backfill);
    assert.deepEqual(read(), worker);
    f.db.sqlite.exec(backfill);
    assert.deepEqual(read(), worker, 'safe to re-run');
    reset();
    changeSource(f, { fulfillmentStatus: 'cancelled' }, SECOND);
    f.db.sqlite.exec(backfill);
    assert.deepEqual([fulfillment(f, SOURCE), fulfillment(f, SECOND), fulfillment(f, OTHER), fulfillment(f, NEW)],
        ['in_progress', 'cancelled', 'ready', 'in_progress']);
    assert.equal(f.db.sqlite.prepare('SELECT count(*) AS n FROM production_jobs WHERE source_changed=1').get().n, 0);
});
