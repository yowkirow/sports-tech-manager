// Supplies to reorder (owner request, November 2026). Print staff tell the owner what is running low from the
// Blanks tab on /print: blank shirts by brand, color and size, and anything else (film, ink, mailers) by name
// and quantity. Each request is a `reorder_request` record that only the Worker writes
// (worker/production-api.ts). The owner sees open requests under Supplier Order, copies them in the supplier
// message format, and marks each one ordered or not; the print staff see that answer on /print.
import { BLANK_COLOR_MAX, BLANK_NOTE_MAX, BLANK_SIZES, MAX_BLANK_COLORS, MAX_BLANKS_PER_SIZE, readCountColors } from './blankCounts.js';

export const REORDER_REQUEST = 'reorder_request';
export const MAX_REORDER_SUPPLIES = 30;
export const SUPPLY_NAME_MAX = 100;
export const REORDER_OUTCOMES = ['ordered', 'declined'];
export const REORDER_STATUS_LABELS = { open: 'Waiting for the owner', ordered: 'Ordered', declined: 'Not ordering' };

const HEX = /^#[0-9a-f]{6}$/i;
const CONTROL = /[\u0000-\u001f\u007f]/;
const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const onlyKeys = (value, keys) => Object.keys(value).every(key => keys.includes(key));
const name = (value, max) => typeof value === 'string' && value !== '' && value === value.trim() && value.length <= max && !CONTROL.test(value);
const date = value => typeof value === 'string' && !Number.isNaN(Date.parse(value));

/**
 * What a request asks for ({ shirts: [{ brand, color, hex, sizes }], supplies: [{ name, quantity }], note }),
 * or null when anything in it is off. A request names at least one shirt or supply; each shirt row (a brand
 * and color, once) orders at least one shirt, and each supply (once, by name) at least one.
 */
export function readReorderRequest(details) {
    if (!plain(details)) return null;
    const { shirts = [], supplies = [], note = '' } = details;
    if (!Array.isArray(shirts) || !Array.isArray(supplies) || !(shirts.length + supplies.length)) return null;
    if (shirts.length > MAX_BLANK_COLORS || supplies.length > MAX_REORDER_SUPPLIES) return null;
    if (typeof note !== 'string' || note.length > BLANK_NOTE_MAX || CONTROL.test(note)) return null;
    const seen = new Set();
    const rows = [];
    for (const row of shirts) {
        if (!plain(row) || !onlyKeys(row, ['brand', 'color', 'hex', 'sizes'])) return null;
        const { brand, color, hex = null, sizes } = row;
        if (!name(brand, BLANK_COLOR_MAX) || !name(color, BLANK_COLOR_MAX)) return null;
        if (hex !== null && (typeof hex !== 'string' || !HEX.test(hex))) return null;
        const key = `${brand}\n${color}`.toLowerCase();
        if (seen.has(key)) return null;
        seen.add(key);
        if (!plain(sizes) || Object.keys(sizes).length !== BLANK_SIZES.length || !onlyKeys(sizes, BLANK_SIZES)) return null;
        if (!BLANK_SIZES.every(size => Number.isSafeInteger(sizes[size]) && sizes[size] >= 0 && sizes[size] <= MAX_BLANKS_PER_SIZE)) return null;
        if (!BLANK_SIZES.some(size => sizes[size] > 0)) return null;
        rows.push({ brand, color, hex, sizes: Object.fromEntries(BLANK_SIZES.map(size => [size, sizes[size]])) });
    }
    const named = new Set();
    const items = [];
    for (const supply of supplies) {
        if (!plain(supply) || !onlyKeys(supply, ['name', 'quantity'])) return null;
        const { name: label, quantity } = supply;
        if (!name(label, SUPPLY_NAME_MAX) || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > MAX_BLANKS_PER_SIZE) return null;
        if (named.has(label.toLowerCase())) return null;
        named.add(label.toLowerCase());
        items.push({ name: label, quantity });
    }
    return { shirts: rows, supplies: items, note: note.trim() };
}

/** The owner's answer: 'ordered', 'declined', or null while the request is open. */
export const reorderStatus = details => (REORDER_OUTCOMES.includes(details?.status) ? details.status : null);

/** Who asked: the name saved with the request. */
export function requestedByName(details) {
    const saved = typeof details?.requestedBy === 'string' ? details.requestedBy.trim() : '';
    return saved || (details?.userRole === 'owner' ? 'Owner' : 'Print staff');
}

/** Every reorder request in a newest-first transaction feed, newest first, skipping any that don't read. */
export function reorderRequests(transactions = []) {
    return transactions.flatMap(transaction => {
        if (transaction?.type !== REORDER_REQUEST) return [];
        const request = readReorderRequest(transaction.details);
        if (!request) return [];
        const status = reorderStatus(transaction.details);
        return [{
            ...request, id: transaction.id, requestedAt: transaction.date, requestedBy: requestedByName(transaction.details),
            status, resolvedAt: status && date(transaction.details.resolvedAt) ? transaction.details.resolvedAt : null
        }];
    });
}

/** How many requests still wait for the owner. */
export const openReorderCount = (transactions = []) => transactions.reduce((count, transaction) => (
    count + (transaction?.type === REORDER_REQUEST && !reorderStatus(transaction.details) && readReorderRequest(transaction.details) ? 1 : 0)), 0);

/** Shirts and supplies a request (or several) asks for. */
export function reorderTotals(requests) {
    const list = Array.isArray(requests) ? requests : [requests];
    return {
        shirts: list.reduce((sum, request) => sum + request.shirts.reduce((rowSum, row) => (
            rowSum + BLANK_SIZES.reduce((sizeSum, size) => sizeSum + row.sizes[size], 0)), 0), 0),
        supplies: new Set(list.flatMap(request => request.supplies.map(supply => supply.name.toLowerCase()))).size
    };
}

/** "24 shirts · 2 supplies", leaving out a part that is zero. */
export function reorderSummary(requests) {
    const { shirts, supplies } = reorderTotals(requests);
    return [shirts && `${shirts.toLocaleString('en-PH')} ${shirts === 1 ? 'shirt' : 'shirts'}`,
        supplies && `${supplies} ${supplies === 1 ? 'supply' : 'supplies'}`].filter(Boolean).join(' · ');
}

/**
 * The message for the supplier, in Supplier Order's format: "Brand - Color" over one "Size - quantity" line
 * per size ordered, then "Supply - quantity", each group apart by a blank line. Several requests merge: the
 * same brand and color, or the same supply, adds up under the first spelling.
 */
export function supplierText(requests) {
    const shirts = new Map();
    const supplies = new Map();
    for (const request of Array.isArray(requests) ? requests : [requests]) {
        for (const row of request.shirts) {
            const key = `${row.brand}\n${row.color}`.toLowerCase();
            const group = shirts.get(key) ?? { label: `${row.brand} - ${row.color}`, sizes: Object.fromEntries(BLANK_SIZES.map(size => [size, 0])) };
            for (const size of BLANK_SIZES) group.sizes[size] += row.sizes[size];
            shirts.set(key, group);
        }
        for (const supply of request.supplies) {
            const key = supply.name.toLowerCase();
            supplies.set(key, { name: supplies.get(key)?.name ?? supply.name, quantity: (supplies.get(key)?.quantity ?? 0) + supply.quantity });
        }
    }
    return [
        ...[...shirts.values()].map(group => [group.label, ...BLANK_SIZES.filter(size => group.sizes[size] > 0)
            .map(size => `${size} - ${group.sizes[size]}`)].join('\n')),
        ...[...supplies.values()].map(supply => `${supply.name} - ${supply.quantity}`)
    ].join('\n\n');
}

/**
 * What GET /api/production/reorders sends, or null when any request in it is off: the newest requests (with
 * who asked, when, and the owner's answer), plus the shop's shirt brands and colors to ask for.
 */
export function readSavedReorders(value) {
    if (!plain(value) || !Array.isArray(value.requests)) return null;
    const requests = [];
    for (const entry of value.requests) {
        const request = readReorderRequest(plain(entry) ? { shirts: entry.shirts, supplies: entry.supplies, note: entry.note } : null);
        const status = entry?.status ?? null;
        if (!request || typeof entry.id !== 'string' || !entry.id || !date(entry.requestedAt) || !name(entry.requestedBy, 200)
            || typeof entry.byYou !== 'boolean' || (status !== null && !REORDER_OUTCOMES.includes(status))
            || (status === null ? entry.resolvedAt != null : !date(entry.resolvedAt))) return null;
        requests.push({ ...request, id: entry.id, requestedAt: entry.requestedAt, requestedBy: entry.requestedBy, byYou: entry.byYou,
            status, resolvedAt: status ? entry.resolvedAt : null });
    }
    const brands = Array.isArray(value.brands) ? [...new Set(value.brands.filter(brand => name(brand, BLANK_COLOR_MAX)))] : [];
    return { requests, brands: brands.length ? brands : ['Sypik'], colors: readCountColors(value).colors };
}
