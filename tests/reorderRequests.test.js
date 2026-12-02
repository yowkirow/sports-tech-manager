import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openReorderCount, readSavedReorders, reorderRequests, reorderSummary, supplierText } from '../src/lib/reorderRequests.js';

const sizes = (patch = {}) => ({ XS: 0, S: 0, M: 0, L: 0, XL: 0, '2XL': 0, ...patch });
const request = (id, details, date = '2026-11-14T02:00:00.000Z') => ({ id, type: 'reorder_request', date, details });

test('the supplier message matches Supplier Order’s format and merges several requests', () => {
    const first = { shirts: [{ brand: 'Sypik', color: 'Black', hex: '#000000', sizes: sizes({ M: 10, L: 12 }) }], supplies: [{ name: 'DTF film roll', quantity: 2 }] };
    const second = {
        shirts: [{ brand: 'sypik', color: 'black', hex: null, sizes: sizes({ L: 3, '2XL': 1 }) }, { brand: 'Sypik', color: 'White', hex: null, sizes: sizes({ S: 4 }) }],
        supplies: [{ name: 'dtf film roll', quantity: 1 }, { name: 'Mailers', quantity: 50 }]
    };
    assert.equal(supplierText(first), 'Sypik - Black\nM - 10\nL - 12\n\nDTF film roll - 2');
    assert.equal(supplierText([first, second]),
        'Sypik - Black\nM - 10\nL - 15\n2XL - 1\n\nSypik - White\nS - 4\n\nDTF film roll - 3\n\nMailers - 50');
    assert.equal(reorderSummary([first, second]), '30 shirts · 2 supplies');
    assert.equal(reorderSummary({ shirts: [], supplies: [{ name: 'Ink', quantity: 1 }] }), '1 supply');
});

test('the owner’s feed counts only open requests that read, newest first', () => {
    const shirts = [{ brand: 'Sypik', color: 'Black', sizes: sizes({ M: 1 }) }];
    const feed = [
        request('c', { shirts, supplies: [], requestedBy: 'Sam', status: 'ordered', resolvedAt: '2026-11-15T00:00:00.000Z' }),
        request('b', { shirts: [], supplies: [], requestedBy: 'Sam' }),
        request('a', { shirts, supplies: [], userRole: 'print_operator' }),
        { id: 'x', type: 'blank_count', details: { rows: [] } }
    ];
    assert.equal(openReorderCount(feed), 1);
    assert.deepEqual(reorderRequests(feed).map(entry => [entry.id, entry.requestedBy, entry.status, entry.resolvedAt]),
        [['c', 'Sam', 'ordered', '2026-11-15T00:00:00.000Z'], ['a', 'Print staff', null, null]]);
});

test('the print staff’s list is refused whole when any request in it is off', () => {
    const entry = { shirts: [], supplies: [{ name: 'Ink', quantity: 1 }], note: '', id: 'r1', requestedAt: '2026-11-14T02:00:00.000Z',
        requestedBy: 'Sam', byYou: true, status: null, resolvedAt: null };
    const read = readSavedReorders({ requests: [entry], brands: ['Sypik', 'Sypik', ' '], colors: [{ name: 'Black', hex: '#000000' }] });
    assert.deepEqual(read.requests, [entry]);
    assert.deepEqual(read.brands, ['Sypik']);
    assert.deepEqual(readSavedReorders({ requests: [], brands: [] }).brands, ['Sypik']);
    for (const patch of [{ status: 'open' }, { status: 'ordered' }, { resolvedAt: '2026-11-15T00:00:00.000Z' }, { byYou: 'yes' }, { requestedBy: '' }, { supplies: [] }]) {
        assert.equal(readSavedReorders({ requests: [{ ...entry, ...patch }] }), null, JSON.stringify(patch));
    }
});
