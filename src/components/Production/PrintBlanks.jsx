import { useState } from 'react';
import clsx from 'clsx';
import { ClipboardPenLine, PackagePlus, RefreshCw } from 'lucide-react';
import BlankBoard, { Swatch } from '../Blanks/BlankBoard.jsx';
import BlankCountDialog from '../Blanks/BlankCountDialog.jsx';
import ReorderRequestDialog from './ReorderRequestDialog.jsx';
import { ProductionNotice } from './ProductionParts.jsx';
import { apiRequest } from '../../lib/apiClient.js';
import { BLANK_SIZES, countedWhen } from '../../lib/blankCounts.js';
import { REORDER_STATUS_LABELS } from '../../lib/reorderRequests.js';
import { useToast } from '../ui/Toast.jsx';
import { useReadOnly, READ_ONLY_HINT } from '../ui/ReadOnly';

const STATUS_CLASS = { open: 'production-status-held', ordered: 'production-status-completed', declined: '' };

/** One request as the print staff see it: what was asked for, by whom and when, and the owner's answer. */
function ReorderEntry({ request }) {
    const status = request.status ?? 'open';
    return (
        <li className="space-y-3 px-4 py-4 sm:px-5">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <span className={clsx('production-status', STATUS_CLASS[status])}>{REORDER_STATUS_LABELS[status]}</span>
                <span className="text-sm text-ink-2">
                    Sent {countedWhen(request.requestedAt)} by {request.byYou ? 'you' : request.requestedBy}
                    {request.resolvedAt && ` · answered ${countedWhen(request.resolvedAt)}`}
                </span>
            </div>
            <ul className="space-y-2 text-sm">
                {request.shirts.map(row => (
                    <li key={`${row.brand}\n${row.color}`} className="flex flex-wrap items-start gap-x-3 gap-y-1">
                        <span className="flex min-w-0 items-start gap-2 font-medium text-ink"><Swatch hex={row.hex} />{row.brand} · {row.color}</span>
                        <span className="num text-ink-2">{BLANK_SIZES.filter(size => row.sizes[size]).map(size => `${size} ${row.sizes[size]}`).join(' · ')}</span>
                    </li>
                ))}
                {request.supplies.map(supply => (
                    <li key={supply.name} className="flex flex-wrap gap-x-3 text-ink">
                        <span className="min-w-0 font-medium [overflow-wrap:anywhere]">{supply.name}</span>
                        <span className="num text-ink-2">× {supply.quantity.toLocaleString('en-PH')}</span>
                    </li>
                ))}
            </ul>
            {request.note && <div className="text-sm text-ink-2"><span className="font-semibold text-ink">Note:</span> {request.note}</div>}
        </li>
    );
}

/** Print staff: supplies running low, sent to the owner to order (owner request, November 2026; src/lib/reorderRequests.js). */
function ReorderRequests({ reorders, online }) {
    const readOnly = useReadOnly();
    const { showToast } = useToast();
    // One request ID per open dialog, so a retry after a lost response replays that send instead of sending it twice.
    const [requesting, setRequesting] = useState(null);
    const send = async request => {
        await apiRequest('/api/production/reorders', { method: 'POST', body: { ...request, requestId: requesting.requestId } });
        await reorders.load();
        setRequesting(null);
        showToast('Reorder request sent. The owner sees it under Supplier Order.', 'success');
    };
    const pastSupplies = reorders.requests.flatMap(request => request.supplies.map(supply => supply.name));

    let list;
    if (reorders.error && !reorders.loaded) {
        list = <div className="px-4 pb-4 sm:px-5">
            <ProductionNotice error>
                <p>Reorder requests could not be loaded. {reorders.error.message}</p>
                <button type="button" className="production-button" disabled={reorders.loading} onClick={reorders.load}>
                    <RefreshCw size={18} aria-hidden="true" />Try again
                </button>
            </ProductionNotice>
        </div>;
    } else if (!reorders.loaded) {
        list = <div className="production-help px-4 sm:px-5" role="status">Loading reorder requests…</div>;
    } else {
        list = <>
            {reorders.error && <div className="px-4 sm:px-5"><ProductionNotice error>Requests could not be refreshed. {reorders.error.message}</ProductionNotice></div>}
            {reorders.requests.length
                ? <ul className="divide-y divide-line border-t border-line">{reorders.requests.map(request => <ReorderEntry key={request.id} request={request} />)}</ul>
                : <div className="border-t border-line px-4 py-4 text-sm text-ink-2 sm:px-5">No requests yet. Requests you send show here with the owner’s answer.</div>}
        </>;
    }

    return (
        <section className="surface mt-6 overflow-hidden" aria-labelledby="print-reorders-title">
            <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
                <div className="min-w-0">
                    <h3 id="print-reorders-title" className="section-title">Reorder requests</h3>
                    <div className="mt-1 text-sm text-ink-2">Running low on blank shirts, film or ink? Tell the owner what to order.</div>
                </div>
                <button type="button" className="production-button production-primary w-full sm:w-auto" disabled={readOnly || !online}
                    title={readOnly ? READ_ONLY_HINT : !online ? 'Reconnect to send a request.' : undefined}
                    onClick={() => setRequesting({ requestId: crypto.randomUUID() })}>
                    <PackagePlus size={18} aria-hidden="true" />Request reorder
                </button>
            </div>
            {list}
            {requesting && <ReorderRequestDialog brands={reorders.brands} colors={reorders.colors} pastSupplies={pastSupplies}
                onClose={() => setRequesting(null)} onSend={send} />}
        </section>
    );
}

/**
 * Print staff: the blank shirts on the shelf as last counted, which they update too (owner request,
 * November 13, 2026; src/lib/blankCounts.js), and supplies to reorder. The owner sees every count on the same board.
 */
export function PrintBlanks({ blanks, reorders, online = true }) {
    const readOnly = useReadOnly();
    const { showToast } = useToast();
    // One request ID per open dialog, so a retry after a lost response replays that save instead of adding it twice.
    const [editing, setEditing] = useState(null);
    const save = async (board, basedOn) => {
        try {
            await apiRequest('/api/production/blanks', { method: 'POST', body: { ...board, basedOn, requestId: editing.requestId } });
        } catch (failure) {
            if (failure?.code === 'production_conflict') await blanks.load();
            throw failure;
        }
        await blanks.load();
        setEditing(null);
        showToast('Blank shirt count saved. The owner sees it now.', 'success');
    };
    const start = <button type="button" className="production-button production-primary w-full sm:w-auto" disabled={readOnly || !online}
        title={readOnly ? READ_ONLY_HINT : !online ? 'Reconnect to update the count.' : undefined}
        onClick={() => setEditing({ requestId: crypto.randomUUID() })}>
        <ClipboardPenLine size={18} aria-hidden="true" />{blanks.blanks ? 'Update count' : 'Enter the count'}
    </button>;

    let content;
    if (blanks.error && !blanks.blanks) {
        content = <ProductionNotice error>
            <p>The blank shirt count could not be loaded. {blanks.error.message}</p>
            <button type="button" className="production-button" disabled={blanks.loading} onClick={blanks.load}>
                <RefreshCw size={18} aria-hidden="true" />Try again
            </button>
        </ProductionNotice>;
    } else if (!blanks.loaded) {
        content = <p className="production-help" role="status">Loading the blank shirt count…</p>;
    } else if (!blanks.blanks) {
        content = <div className="production-empty">
            <h3>No count yet</h3>
            <p>Count the blank shirts on the shelf and enter them by color and size. The owner sees the same board.</p>
            <div className="mt-4">{start}</div>
        </div>;
    } else {
        content = <>
            {blanks.error && <ProductionNotice error>The count could not be refreshed. {blanks.error.message} This is the last count loaded.</ProductionNotice>}
            <BlankBoard count={blanks.blanks} title="Blank shirts" headingLevel={3} action={start} />
            <p className="production-help">Update the count when you take blanks for printing or count the shelf. The owner sees each update.</p>
        </>;
    }
    return <>
        {content}
        <ReorderRequests reorders={reorders} online={online} />
        {editing && <BlankCountDialog count={blanks.blanks} suggested={blanks.suggested} colors={blanks.colors} forStaff
            onClose={() => setEditing(null)} onSave={save} />}
    </>;
}
