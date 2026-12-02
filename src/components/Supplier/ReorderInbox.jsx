import { useMemo, useRef, useState } from 'react';
import clsx from 'clsx';
import { Check, Copy, PackageCheck } from 'lucide-react';
import { useToast } from '../ui/Toast';
import { useReadOnly, READ_ONLY_HINT } from '../ui/ReadOnly';
import { apiRequest } from '../../lib/apiClient.js';
import { countedWhen } from '../../lib/blankCounts.js';
import { REORDER_STATUS_LABELS, reorderRequests, reorderSummary, supplierText } from '../../lib/reorderRequests.js';

const ANSWERED_SHOWN = 10;
const STATUS_BADGE = {
    open: 'border-amber-500/40 text-amber-300',
    ordered: 'border-emerald-500/40 text-emerald-300',
    declined: 'border-line text-ink-2'
};

/**
 * The owner's side of the print staff's reorder requests (src/lib/reorderRequests.js): each open request in
 * the supplier message format, ready to copy, then marked ordered or not so the print staff see the answer.
 */
export default function ReorderInbox({ transactions, refetch }) {
    const { showToast } = useToast();
    const readOnly = useReadOnly();
    const titleRef = useRef(null);
    const [busy, setBusy] = useState(null);
    const [copied, setCopied] = useState(null);
    const requests = useMemo(() => reorderRequests(transactions), [transactions]);
    const open = requests.filter(request => !request.status);
    const answered = requests.filter(request => request.status).slice(0, ANSWERED_SHOWN);
    if (!requests.length) return null;

    const copy = async (key, text) => {
        try {
            await navigator.clipboard.writeText(text);
            setCopied(key);
            setTimeout(() => setCopied(current => (current === key ? null : current)), 2000);
            showToast('Copied. Paste it into your message to the supplier.', 'success');
        } catch {
            showToast('Copying failed. Select the text and copy it instead.', 'error');
        }
    };

    const answer = async (request, outcome) => {
        setBusy(request.id);
        try {
            await apiRequest(`/api/production/reorders/${request.id}/resolve`, { method: 'POST', body: { outcome, requestId: crypto.randomUUID() } });
            showToast(outcome === 'ordered' ? 'Marked ordered. The print staff see it now.' : 'Marked not ordering. The print staff see it now.', 'success');
        } catch (error) {
            showToast(error.message, 'error');
        } finally {
            await refetch();
            setBusy(null);
            titleRef.current?.focus();
        }
    };

    return (
        <section className="surface shrink-0 overflow-hidden" aria-labelledby="reorder-inbox-title">
            <div className="flex flex-col gap-3 border-b border-line p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
                <div className="min-w-0">
                    <h2 id="reorder-inbox-title" ref={titleRef} tabIndex={-1} className="section-title flex items-center gap-2 outline-none">
                        <PackageCheck size={18} className="text-ink-3" aria-hidden="true" />
                        Reorder requests from print staff
                    </h2>
                    <div className="mt-1 text-sm text-ink-2" aria-live="polite">
                        {open.length
                            ? <><span className="num font-semibold text-ink">{open.length}</span> open · {reorderSummary(open)}</>
                            : 'Nothing waiting. New requests from the print queue show here.'}
                    </div>
                </div>
                {open.length > 1 && (
                    <button type="button" className="btn-secondary w-full sm:w-auto" onClick={() => copy('all', supplierText(open))}>
                        {copied === 'all' ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
                        {copied === 'all' ? 'Copied' : `Copy all open (${open.length})`}
                    </button>
                )}
            </div>

            {open.length > 0 && (
                <ul className="divide-y divide-line">
                    {open.map(request => (
                        <li key={request.id} className="grid gap-4 p-4 sm:p-5 lg:grid-cols-[minmax(0,1fr)_13rem] lg:gap-6">
                            <div className="min-w-0 space-y-3">
                                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                                    <span className={clsx('badge', STATUS_BADGE.open)}>{REORDER_STATUS_LABELS.open}</span>
                                    <span className="text-ink-2">
                                        <span className="font-semibold text-ink">{request.requestedBy}</span> · {countedWhen(request.requestedAt)} · {reorderSummary(request)}
                                    </span>
                                </div>
                                <pre aria-label={`Supplier message for ${request.requestedBy}’s request`}
                                    className="whitespace-pre-wrap rounded-lg bg-well p-4 font-mono text-sm leading-relaxed text-ink [overflow-wrap:anywhere]">{supplierText(request)}</pre>
                                {request.note && <div className="text-sm text-ink-2"><span className="font-semibold text-ink">Note:</span> {request.note}</div>}
                            </div>
                            <div className="flex flex-col gap-2 sm:flex-row lg:flex-col">
                                <button type="button" className="btn-primary w-full sm:flex-1 lg:flex-none" onClick={() => copy(request.id, supplierText(request))}>
                                    {copied === request.id ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
                                    {copied === request.id ? 'Copied' : 'Copy for supplier'}
                                </button>
                                <button type="button" className="btn-success w-full sm:flex-1 lg:flex-none" disabled={readOnly || busy !== null}
                                    title={readOnly ? READ_ONLY_HINT : undefined} onClick={() => answer(request, 'ordered')}>
                                    {busy === request.id ? 'Saving…' : 'Mark ordered'}
                                </button>
                                <button type="button" className="btn-ghost w-full sm:flex-1 lg:flex-none" disabled={readOnly || busy !== null}
                                    title={readOnly ? READ_ONLY_HINT : undefined} onClick={() => answer(request, 'declined')}>
                                    Not ordering
                                </button>
                            </div>
                        </li>
                    ))}
                </ul>
            )}

            {answered.length > 0 && (
                <details className="group border-t border-line">
                    <summary className="flex min-h-11 cursor-pointer items-center px-4 text-sm font-semibold text-ink-2 hover:text-ink sm:px-5">
                        Answered requests ({answered.length})
                    </summary>
                    <ul className="divide-y divide-line border-t border-line">
                        {answered.map(request => (
                            <li key={request.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-sm sm:px-5">
                                <span className={clsx('badge', STATUS_BADGE[request.status])}>{REORDER_STATUS_LABELS[request.status]}</span>
                                <span className="text-ink-2">
                                    <span className="font-semibold text-ink">{request.requestedBy}</span> · {countedWhen(request.requestedAt)} · {reorderSummary(request)}
                                    {request.resolvedAt && ` · answered ${countedWhen(request.resolvedAt)}`}
                                </span>
                            </li>
                        ))}
                    </ul>
                </details>
            )}
        </section>
    );
}
