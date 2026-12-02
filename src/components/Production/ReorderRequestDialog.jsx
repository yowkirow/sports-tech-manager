import { useId, useState } from 'react';
import clsx from 'clsx';
import { Loader2, Plus, X } from 'lucide-react';
import Dialog from '../ui/Dialog';
import { Swatch } from '../Blanks/BlankBoard';
import { BLANK_COLOR_MAX, BLANK_NOTE_MAX, BLANK_SIZES, MAX_BLANK_COLORS, MAX_BLANKS_PER_SIZE, blankHex } from '../../lib/blankCounts';
import { MAX_REORDER_SUPPLIES, SUPPLY_NAME_MAX, readReorderRequest } from '../../lib/reorderRequests';

const WHOLE = /^\d+$/;
// Phones: the shirt and its remove button, then the six sizes in one row under them. Wider screens: one row.
// 48px controls throughout: this is the print floor's dialog.
const SHIRT_ROW = 'grid grid-cols-[minmax(0,1fr)_3rem] items-center gap-x-2 gap-y-2 sm:grid-cols-[minmax(0,1fr)_repeat(6,3.5rem)_3rem]';
const SUPPLY_ROW = 'grid grid-cols-[minmax(0,1fr)_5.5rem_3rem] items-center gap-2';
const typed = value => value.trim();
const tidy = value => value.replace(/\s+/g, ' ').trim();
const badSize = value => typed(value) !== '' && (!WHOLE.test(typed(value)) || Number(typed(value)) > MAX_BLANKS_PER_SIZE);
const badQuantity = value => !WHOLE.test(typed(value)) || Number(typed(value)) < 1 || Number(typed(value)) > MAX_BLANKS_PER_SIZE;
const shirtsIn = row => BLANK_SIZES.reduce((sum, size) => sum + (badSize(row.values[size]) ? 0 : Number(typed(row.values[size]) || 0)), 0);
const label = row => `${row.brand} ${row.color}`;

/** The first thing to fix in the request as typed, or ''. Empty size boxes order none. */
function problemWith(shirts, supplies) {
    if (!shirts.length && !supplies.length) return 'Add the shirts or supplies to order.';
    for (const row of shirts) {
        const size = BLANK_SIZES.find(entry => badSize(row.values[entry]));
        if (size) return `Enter ${label(row)} ${size} as a whole number from 0 to 100,000.`;
        if (!shirtsIn(row)) return `Enter how many ${label(row)} shirts to order, or remove the row.`;
    }
    const supply = supplies.find(entry => badQuantity(entry.quantity));
    return supply ? `Enter how many ${supply.name} to order, from 1 to 100,000.` : '';
}

// Each open dialog sends under one request ID, so a retry after a lost response replays the first send.
const unconfirmed = failure => !failure?.status || failure.code === 'invalid_response'
    || (failure.status >= 500 && failure.code !== 'maintenance_read_only');
function sendError(failure) {
    if (failure?.code === 'production_receipt_conflict') return 'Your request went through. Close this to see it.';
    if (unconfirmed(failure)) return 'The request wasn’t confirmed. Check your connection and send again; it won’t be sent twice.';
    return failure.message || 'The request couldn’t be sent. Try again.';
}

/**
 * Print staff tell the owner what to order: blank shirts by brand, color and size, and other supplies by
 * name and quantity. `brands` and `colors` are the shop's, `pastSupplies` names asked for before.
 * `onSend(request)` sends it; the dialog stays open with the typed request if that fails.
 */
export default function ReorderRequestDialog({ brands, colors, pastSupplies = [], onClose, onSend }) {
    const formId = useId();
    const [shirts, setShirts] = useState([]);
    const [supplies, setSupplies] = useState([]);
    const [brand, setBrand] = useState(brands[0] ?? 'Sypik');
    const [color, setColor] = useState('');
    const [shirtProblem, setShirtProblem] = useState('');
    const [supplyName, setSupplyName] = useState('');
    const [supplyProblem, setSupplyProblem] = useState('');
    const [added, setAdded] = useState(null);
    const [note, setNote] = useState('');
    const [checked, setChecked] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const problem = problemWith(shirts, supplies);
    const shown = (checked && problem) || error;
    const shirtTotal = shirts.reduce((sum, row) => sum + shirtsIn(row), 0);
    const listed = new Set(supplies.map(supply => supply.name.toLowerCase()));
    const supplySuggestions = [...new Set(pastSupplies)].filter(name => !listed.has(name.toLowerCase()));
    const colorSuggestions = colors.map(entry => entry.name.trim()).filter(name => name
        && !shirts.some(row => row.brand === brand && row.color.toLowerCase() === name.toLowerCase()));

    const addShirt = () => {
        const name = tidy(color);
        if (!name) { setShirtProblem('Type or choose the color to order.'); return; }
        if (name.length > BLANK_COLOR_MAX) { setShirtProblem(`Keep the color name to ${BLANK_COLOR_MAX} characters.`); return; }
        if (shirts.some(row => row.brand.toLowerCase() === brand.toLowerCase() && row.color.toLowerCase() === name.toLowerCase())) {
            setShirtProblem(`${brand} ${name} is already on the list.`);
            return;
        }
        const known = colors.find(entry => entry.name.trim().toLowerCase() === name.toLowerCase());
        const key = crypto.randomUUID();
        setShirts(current => [...current, {
            key, brand, color: known?.name.trim() ?? name, hex: blankHex(known?.hex),
            values: Object.fromEntries(BLANK_SIZES.map(size => [size, '']))
        }]);
        setAdded(key);
        setColor('');
        setShirtProblem('');
    };
    const addSupply = () => {
        const name = tidy(supplyName);
        if (!name) { setSupplyProblem('Type what to order.'); return; }
        if (name.length > SUPPLY_NAME_MAX) { setSupplyProblem(`Keep the name to ${SUPPLY_NAME_MAX} characters.`); return; }
        if (listed.has(name.toLowerCase())) { setSupplyProblem(`${name} is already on the list.`); return; }
        const key = crypto.randomUUID();
        setSupplies(current => [...current, { key, name, quantity: '' }]);
        setAdded(key);
        setSupplyName('');
        setSupplyProblem('');
    };
    const editSize = (key, size, value) => setShirts(current => current.map(row => (
        row.key === key ? { ...row, values: { ...row.values, [size]: value } } : row)));
    const editQuantity = (key, value) => setSupplies(current => current.map(supply => (supply.key === key ? { ...supply, quantity: value } : supply)));
    const submit = async event => {
        event.preventDefault();
        setChecked(true);
        if (problem || busy) return;
        const request = readReorderRequest({
            shirts: shirts.map(row => ({ brand: row.brand, color: row.color, hex: row.hex,
                sizes: Object.fromEntries(BLANK_SIZES.map(size => [size, Number(typed(row.values[size]) || 0)])) })),
            supplies: supplies.map(supply => ({ name: supply.name, quantity: Number(typed(supply.quantity)) })),
            note: note.trim()
        });
        if (!request) { setError('Check the shirts and supplies, then send again.'); return; }
        setBusy(true);
        setError('');
        try { await onSend({ shirts: request.shirts, supplies: request.supplies, ...(request.note ? { note: request.note } : {}) }); }
        catch (failure) { setError(sendError(failure)); }
        finally { setBusy(false); }
    };
    const enterAdds = add => event => { if (event.key === 'Enter') { event.preventDefault(); add(); } };

    return (
        <Dialog
            onClose={() => { if (!busy) onClose(); }}
            title="Request a reorder"
            description="List what’s running low. The owner sees it under Supplier Order and copies it for the supplier."
            size="lg"
            footer={(
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <p className="text-sm text-ink-2">
                        <span className="num font-semibold text-ink">{shirtTotal.toLocaleString('en-PH')}</span>
                        {` ${shirtTotal === 1 ? 'shirt' : 'shirts'} · `}
                        <span className="num font-semibold text-ink">{supplies.length}</span>
                        {` ${supplies.length === 1 ? 'supply' : 'supplies'}`}
                    </p>
                    <div className="flex flex-col-reverse gap-3 sm:flex-row">
                        <button type="button" onClick={onClose} disabled={busy} className="btn-secondary min-h-12">Cancel</button>
                        <button type="submit" form={formId} disabled={busy} className="btn-primary min-h-12">
                            {busy && <Loader2 size={18} className="animate-spin" aria-hidden="true" />}
                            {busy ? 'Sending…' : 'Send request'}
                        </button>
                    </div>
                </div>
            )}
        >
            <form id={formId} onSubmit={submit} noValidate>
                <fieldset disabled={busy} className="m-0 min-w-0 space-y-7 border-0 p-0">
                    <section aria-labelledby={`${formId}-shirts`} className="space-y-3">
                        <h3 id={`${formId}-shirts`} className="section-title">Blank shirts</h3>
                        {shirts.length > 0 && (
                            <div>
                                <div aria-hidden="true" className={clsx(SHIRT_ROW, 'hidden pb-2 text-xs font-medium text-ink-2 sm:grid')}>
                                    <span>Shirt</span>
                                    {BLANK_SIZES.map(size => <span key={size} className="text-center">{size}</span>)}
                                    <span />
                                </div>
                                <ul className="divide-y divide-line border-y border-line">
                                    {shirts.map(row => (
                                        <li key={row.key} className={clsx(SHIRT_ROW, 'py-3')}>
                                            <div className="col-start-1 row-start-1 flex min-w-0 items-start gap-2 font-medium text-ink">
                                                <Swatch hex={row.hex} />
                                                <span className="min-w-0">{row.brand} · {row.color}</span>
                                            </div>
                                            <button type="button" onClick={() => setShirts(current => current.filter(entry => entry.key !== row.key))}
                                                className="icon-btn col-start-2 row-start-1 size-12 hover:text-red-300 sm:col-start-8" aria-label={`Remove ${label(row)}`}>
                                                <X size={18} aria-hidden="true" />
                                            </button>
                                            <div className="col-span-2 grid grid-cols-6 gap-2 sm:contents">
                                                {BLANK_SIZES.map((size, index) => (
                                                    <label key={size} className="flex min-w-0 flex-col items-center gap-1 text-xs font-medium text-ink-2">
                                                        <span className="sm:sr-only">{size}</span>
                                                        <input value={row.values[size]} onChange={event => editSize(row.key, size, event.target.value)}
                                                            inputMode="numeric" autoComplete="off" placeholder="0" aria-label={`${label(row)} ${size}`}
                                                            autoFocus={added === row.key && index === 0}
                                                            aria-invalid={badSize(row.values[size]) || (checked && !shirtsIn(row)) || undefined}
                                                            className={clsx('field num min-h-12 px-1 text-center', (badSize(row.values[size]) || (checked && !shirtsIn(row))) && 'border-red-400/70')} />
                                                    </label>
                                                ))}
                                            </div>
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        )}
                        {shirts.length < MAX_BLANK_COLORS && (
                            <div>
                                <label htmlFor={`${formId}-color`} className="field-label">{shirts.length ? 'Add another color' : 'Add a color to order'}</label>
                                <div className="flex flex-col gap-2 sm:flex-row">
                                    {brands.length > 1 && (
                                        <select value={brand} onChange={event => { setBrand(event.target.value); setShirtProblem(''); }}
                                            aria-label="Brand" className="field min-h-12 sm:max-w-44">
                                            {brands.map(name => <option key={name} value={name}>{name}</option>)}
                                        </select>
                                    )}
                                    <div className="flex min-w-0 flex-1 gap-2">
                                        <input id={`${formId}-color`} value={color} list={`${formId}-colors`} maxLength={BLANK_COLOR_MAX} autoComplete="off"
                                            onChange={event => { setColor(event.target.value); setShirtProblem(''); }} onKeyDown={enterAdds(addShirt)}
                                            placeholder={brands.length > 1 ? 'Choose or type a color' : `Choose or type a ${brand} color`}
                                            className="field min-h-12" aria-describedby={shirtProblem ? `${formId}-color-problem` : undefined} />
                                        <datalist id={`${formId}-colors`}>{colorSuggestions.map(name => <option key={name} value={name} />)}</datalist>
                                        <button type="button" onClick={addShirt} className="btn-secondary min-h-12 shrink-0">
                                            <Plus size={16} aria-hidden="true" /> Add
                                        </button>
                                    </div>
                                </div>
                                {shirtProblem && <p id={`${formId}-color-problem`} role="alert" className="mt-1.5 text-sm text-red-300">{shirtProblem}</p>}
                            </div>
                        )}
                    </section>

                    <section aria-labelledby={`${formId}-supplies`} className="space-y-3">
                        <h3 id={`${formId}-supplies`} className="section-title">Other supplies</h3>
                        {supplies.length > 0 && (
                            <div>
                                <div aria-hidden="true" className={clsx(SUPPLY_ROW, 'pb-2 text-xs font-medium text-ink-2')}>
                                    <span>Supply</span><span className="text-center">How many</span><span />
                                </div>
                                <ul className="divide-y divide-line border-y border-line">
                                    {supplies.map(supply => (
                                        <li key={supply.key} className={clsx(SUPPLY_ROW, 'py-3')}>
                                            <span className="min-w-0 font-medium text-ink [overflow-wrap:anywhere]">{supply.name}</span>
                                            <input value={supply.quantity} onChange={event => editQuantity(supply.key, event.target.value)}
                                                inputMode="numeric" autoComplete="off" aria-label={`How many ${supply.name}`} autoFocus={added === supply.key}
                                                aria-invalid={(checked && badQuantity(supply.quantity)) || undefined}
                                                className={clsx('field num min-h-12 px-1 text-center', checked && badQuantity(supply.quantity) && 'border-red-400/70')} />
                                            <button type="button" onClick={() => setSupplies(current => current.filter(entry => entry.key !== supply.key))}
                                                className="icon-btn size-12 hover:text-red-300" aria-label={`Remove ${supply.name}`}>
                                                <X size={18} aria-hidden="true" />
                                            </button>
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        )}
                        {supplies.length < MAX_REORDER_SUPPLIES && (
                            <div>
                                <label htmlFor={`${formId}-supply`} className="field-label">{supplies.length ? 'Add another supply' : 'Add a supply to order'}</label>
                                <div className="flex gap-2">
                                    <input id={`${formId}-supply`} value={supplyName} list={`${formId}-past`} maxLength={SUPPLY_NAME_MAX} autoComplete="off"
                                        onChange={event => { setSupplyName(event.target.value); setSupplyProblem(''); }} onKeyDown={enterAdds(addSupply)}
                                        placeholder="e.g. DTF film, ink, mailer bags" className="field min-h-12"
                                        aria-describedby={supplyProblem ? `${formId}-supply-problem` : undefined} />
                                    <datalist id={`${formId}-past`}>{supplySuggestions.map(name => <option key={name} value={name} />)}</datalist>
                                    <button type="button" onClick={addSupply} className="btn-secondary min-h-12 shrink-0">
                                        <Plus size={16} aria-hidden="true" /> Add
                                    </button>
                                </div>
                                {supplyProblem && <p id={`${formId}-supply-problem`} role="alert" className="mt-1.5 text-sm text-red-300">{supplyProblem}</p>}
                            </div>
                        )}
                    </section>

                    <div>
                        <label htmlFor={`${formId}-note`} className="field-label">Note (optional)</label>
                        <input id={`${formId}-note`} value={note} maxLength={BLANK_NOTE_MAX} autoComplete="off" onChange={event => setNote(event.target.value)}
                            placeholder="e.g. Needed before Thursday’s cutoff" className="field min-h-12" />
                    </div>
                </fieldset>
                {shown && <p role="alert" className="mt-4 text-sm text-red-300">{shown}</p>}
            </form>
        </Dialog>
    );
}
