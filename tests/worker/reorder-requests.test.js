import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { handleBusinessRequest } from '../../worker/business-api.ts';
import { handleProductionRequest } from '../../worker/production-api.ts';
import { HttpError } from '../../worker/errors.ts';
import { openReorderCount, reorderRequests } from '../../src/lib/reorderRequests.js';

const directory = new URL('../../worker/migrations/', import.meta.url);
const migrations = readdirSync(directory).filter(name => name.endsWith('.sql')).sort()
    .map(name => readFileSync(new URL(name, directory), 'utf8'));
const owner = { id: 'owner', email: 'owner@example.invalid', role: 'owner' };
const printer = { id: 'printer', email: 'printer@example.invalid', role: 'print_operator' };
const other = { id: 'other', email: 'other@example.invalid', role: 'print_operator' };
const former = { id: 'former', email: 'former@example.invalid', role: 'print_operator' };
const reseller = { id: 'reseller', email: 'reseller@example.invalid', role: 'reseller' };

// Real SQLite migrations with D1's batch shape.
class LocalD1 {
    constructor(t) {
        this.sqlite = new DatabaseSync(':memory:');
        for (const migration of migrations) this.sqlite.exec(migration);
        for (const member of [owner, printer, other, former, reseller]) {
            this.sqlite.prepare('INSERT INTO members(id,email,role,active) VALUES (?,?,?,?)')
                .run(member.id, member.email, member.role, member === former ? 0 : 1);
        }
        this.sqlite.prepare("INSERT INTO member_profiles(member_id,profile) VALUES ('printer',?)").run(JSON.stringify({ full_name: 'Sam' }));
        t.after(() => this.sqlite.close());
    }
    prepare(sql) {
        const db = this;
        return {
            sql, values: [],
            bind(...values) { this.values = values; return this; },
            async all() { return db.execute(this); },
            async run() { return db.execute(this); },
            async first(column) {
                const row = db.execute(this).results[0];
                return column ? row?.[column] ?? null : row ?? null;
            }
        };
    }
    execute(statement) {
        return { success: true, results: this.sqlite.prepare(statement.sql).all(...statement.values), meta: {} };
    }
    async batch(statements) {
        this.sqlite.exec('BEGIN');
        try {
            const results = statements.map(statement => this.execute(statement));
            this.sqlite.exec('COMMIT');
            return results;
        } catch (error) {
            this.sqlite.exec('ROLLBACK');
            throw new Error(`D1_ERROR: ${error.message}: SQLITE_CONSTRAINT`, { cause: error });
        }
    }
}

const env = db => ({ DB: db, ENVIRONMENT: 'production', PRINT_QUEUE_ENABLED: 'true' });
async function production(db, member, path, body) {
    const response = await handleProductionRequest(new Request(`https://app.example.invalid${path}`, {
        ...(body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    }), env(db), member);
    assert.equal(response.status, 200);
    return response.json();
}
async function business(db, member, path, method, body) {
    const response = await handleBusinessRequest(new Request(`https://app.example.invalid${path}`, {
        method, headers: { 'Content-Type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) })
    }), env(db), member);
    assert.equal(response.status, 200);
    return response.json();
}
const rejects = (status, code) => error => {
    assert.ok(error instanceof HttpError, error.stack);
    assert.deepEqual([error.status, error.code], [status, code]);
    return true;
};
const sizes = (patch = {}) => ({ XS: 0, S: 0, M: 10, L: 12, XL: 0, '2XL': 0, ...patch });
const black = (patch = {}) => ({ brand: 'Sypik', color: 'Black', hex: '#000000', sizes: sizes(patch) });
const film = { name: 'DTF film roll', quantity: 2 };
const send = (db, member, request, requestId = crypto.randomUUID()) => production(db, member, '/api/production/reorders', { ...request, requestId });
const list = (db, member) => production(db, member, '/api/production/reorders');
const answer = (db, member, id, outcome, requestId = crypto.randomUUID()) =>
    production(db, member, `/api/production/reorders/${id}/resolve`, { outcome, requestId });
const requestRows = db => db.sqlite.prepare("SELECT id,type,category,amount,date,description,details FROM transactions WHERE type='reorder_request' ORDER BY rowid")
    .all().map(row => ({ ...row, details: JSON.parse(row.details) }));
const ownerFeed = async db => (await business(db, owner, '/api/transactions?limit=100', 'GET')).rows;

test('print staff send a request that the owner sees under Supplier Order, then the owner’s answer', async t => {
    const db = new LocalD1(t);
    const sent = await send(db, printer, { shirts: [black()], supplies: [film], note: ' Before Sunday ' });
    assert.deepEqual(requestRows(db), [{
        id: sent.id, type: 'reorder_request', category: 'stock', amount: '0', date: sent.requestedAt, description: 'Supply reorder request',
        details: { shirts: [black()], supplies: [film], note: 'Before Sunday', requestedBy: 'Sam', createdBy: printer.email, userRole: 'print_operator' }
    }]);

    const feed = await ownerFeed(db);
    assert.equal(openReorderCount(feed), 1);
    assert.deepEqual(reorderRequests(feed).map(request => [request.id, request.requestedBy, request.status]), [[sent.id, 'Sam', null]]);

    const staffView = await list(db, printer);
    assert.deepEqual(staffView.requests, [{ shirts: [black()], supplies: [film], note: 'Before Sunday', id: sent.id,
        requestedAt: sent.requestedAt, requestedBy: 'Sam', byYou: true, status: null, resolvedAt: null }]);
    assert.equal((await list(db, other)).requests[0].byYou, false);
    assert.doesNotMatch(JSON.stringify(staffView), /@/, 'staff never see an email');

    const answered = await answer(db, owner, sent.id.toUpperCase(), 'ordered');
    assert.deepEqual([answered.id, answered.status], [sent.id, 'ordered']);
    const [seen] = (await list(db, printer)).requests;
    assert.deepEqual([seen.status, seen.resolvedAt], ['ordered', answered.resolvedAt]);
    assert.equal(openReorderCount(await ownerFeed(db)), 0);
    assert.equal(requestRows(db)[0].details.resolvedBy, 'Owner');
});

test('a request is answered once; the print staff cannot answer one', async t => {
    const db = new LocalD1(t);
    const sent = await send(db, printer, { shirts: [], supplies: [film] });
    await assert.rejects(answer(db, printer, sent.id, 'ordered'), rejects(403, 'production_forbidden'));
    await answer(db, owner, sent.id, 'declined');
    await assert.rejects(answer(db, owner, sent.id, 'ordered'), rejects(409, 'production_conflict'));
    assert.equal(requestRows(db)[0].details.status, 'declined');
    await assert.rejects(answer(db, owner, crypto.randomUUID(), 'ordered'), rejects(409, 'production_conflict'));
    await assert.rejects(answer(db, owner, 'not-an-id', 'ordered'), rejects(404, 'not_found'));
    for (const outcome of ['open', 'Ordered', null]) {
        await assert.rejects(answer(db, owner, sent.id, outcome), rejects(400, 'production_invalid'));
    }
});

test('a retried send is recorded once', async t => {
    const db = new LocalD1(t);
    const body = { shirts: [black()], supplies: [] };
    const first = await send(db, printer, body, 'retry-1');
    assert.deepEqual(await send(db, printer, body, 'retry-1'), first);
    assert.equal(requestRows(db).length, 1);
    await assert.rejects(send(db, printer, { ...body, shirts: [black({ M: 1 })] }, 'retry-1'), rejects(409, 'production_receipt_conflict'));
    assert.equal(requestRows(db).length, 1);
});

test('only active owner or print staff send a whole request, and only through this endpoint', async t => {
    const db = new LocalD1(t);
    for (const [label, body] of [
        ['nothing asked for', { shirts: [], supplies: [] }],
        ['no supplies list', { shirts: [black()] }],
        ['a shirt row with no shirts', { shirts: [black({ M: 0, L: 0 })], supplies: [] }],
        ['a color twice', { shirts: [black(), { ...black(), color: 'BLACK' }], supplies: [] }],
        ['a missing size', { shirts: [{ ...black(), sizes: { M: 1 } }], supplies: [] }],
        ['a fraction', { shirts: [black({ M: 0.5 })], supplies: [] }],
        ['no brand', { shirts: [{ color: 'Black', sizes: sizes() }], supplies: [] }],
        ['a supply of zero', { shirts: [], supplies: [{ name: 'Ink', quantity: 0 }] }],
        ['a supply twice', { shirts: [], supplies: [film, { name: 'dtf film roll', quantity: 1 }] }],
        ['an untrimmed supply', { shirts: [], supplies: [{ name: ' Ink ', quantity: 1 }] }],
        ['a long note', { shirts: [], supplies: [film], note: 'x'.repeat(201) }],
        ['an extra field', { shirts: [], supplies: [film], requestedBy: 'Boss' }]
    ]) {
        await assert.rejects(send(db, printer, body), rejects(400, 'production_invalid'), label);
    }
    for (const member of [reseller, former]) {
        await assert.rejects(send(db, member, { shirts: [], supplies: [film] }), rejects(403, 'production_forbidden'));
        await assert.rejects(list(db, member), rejects(403, 'production_forbidden'));
    }
    await assert.rejects(business(db, owner, '/api/transactions', 'POST', { requestId: 'old-path', rows: [{
        id: crypto.randomUUID(), type: 'reorder_request', category: 'stock', amount: 0, date: '2026-11-13T01:00:00Z',
        details: { shirts: [], supplies: [film] }
    }] }), rejects(400, 'validation_error'));
    assert.equal(requestRows(db).length, 0);

    // The owner answers from Supplier Order, never by editing the record; deleting one is allowed.
    const sent = await send(db, owner, { shirts: [], supplies: [film] });
    const [stored] = requestRows(db);
    assert.equal(stored.details.requestedBy, 'Owner');
    await assert.rejects(business(db, owner, `/api/transactions/${sent.id}`, 'PATCH', {
        expected: stored, updates: { details: { ...stored.details, status: 'ordered' } }, requestId: 'edit'
    }), rejects(400, 'validation_error'));
    await business(db, owner, `/api/transactions/${sent.id}`, 'DELETE', { expected: stored, requestId: 'undo' });
    assert.deepEqual([requestRows(db).length, (await list(db, printer)).requests], [0, []]);
});

test('print staff get the shop’s brands and colors to ask for', async t => {
    const db = new LocalD1(t);
    let second = 0;
    const seed = (type, details) => db.sqlite.prepare(`INSERT INTO transactions(id,type,category,amount,date,details)
        VALUES (?,?,'catalog','0',?,?)`).run(crypto.randomUUID(), type, `2026-10-01T00:00:${String(second++).padStart(2, '0')}Z`, JSON.stringify(details));
    seed('define_brand', { name: 'Sypik' });
    seed('define_brand', { name: 'Court Club' });
    seed('define_brand', { name: 'Old Brand' });
    seed('delete_brand', { name: 'Old Brand' });
    seed('define_color', { name: 'Peach', hex: '#CA6949' });
    const { brands, colors, requests } = await list(db, printer);
    assert.deepEqual(requests, []);
    assert.deepEqual([...brands].sort(), ['Court Club', 'Sypik']);
    assert.ok(colors.some(color => color.name === 'Peach' && color.hex === '#ca6949'));
});
