/** Side panel for one purchase bill: details, items, payments, history and the scan beside them. */
import React, { useEffect, useState } from 'react';
import { Eye, IndianRupee, Pencil, RefreshCw, X } from 'lucide-react';
import { inventoryApi } from '../../services/api';
import { BILL_STATE_LABEL, billDay, billState, dueDay, inr, serverMessage } from '../../utils/billTotals';
import { BillFile } from './BillFile';

interface Props {
  billId: string | null;
  onClose: () => void;
  onEdit: (bill: any) => void;
  onPay: (bill: any) => void;
  onView: (bill: any) => void;
  /** The bill was cancelled or its payment status was confirmed */
  onChanged: (message: string) => void;
}

const ACTION_LABEL: Record<string, string> = {
  BILL_CREATED: 'Saved',
  BILL_DRAFT_SAVED: 'Draft saved',
  BILL_EDITED: 'Edited',
  BILL_CANCELLED: 'Cancelled',
  BILL_CONFIRMED_PAID: 'Confirmed as paid',
  BILL_MARKED_UNPAID: 'Marked as still to pay',
};

const CHANGE_LABEL: Record<string, string> = {
  number: 'Bill number', date: 'Bill date', dueDate: 'Due date', supplier: 'Supplier', items: 'Items', gst: 'GST', total: 'Total', notes: 'Notes',
};

const parse = (s: unknown): Record<string, any> | null => {
  try {
    return typeof s === 'string' ? JSON.parse(s) : null;
  } catch {
    return null;
  }
};

function changes(h: any): string[] {
  const a = parse(h.before);
  const b = parse(h.after);
  if (h.action !== 'BILL_EDITED' || !a || !b) return [];
  return Object.keys(CHANGE_LABEL)
    .filter((k) => (a[k] ?? '') !== (b[k] ?? ''))
    .map((k) => `${CHANGE_LABEL[k]}: ${a[k] || 'empty'} → ${b[k] || 'empty'}`);
}

const btn =
  'inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold hover:bg-slate-100 disabled:opacity-50 dark:border-[#2A3042] dark:hover:bg-white/5';

export function BillDetailPanel({ billId, onClose, onEdit, onPay, onView, onChanged }: Props) {
  const [bill, setBill] = useState<any | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setBill(null);
    setError(null);
    setCancelling(false);
    setReason('');
    setBusy(false);
    if (!billId) return;
    let live = true;
    inventoryApi
      .getPurchaseBill(billId)
      .then((res) => live && setBill(res.data))
      .catch((err) => live && setError(serverMessage(err, 'The bill could not be opened.')));
    return () => {
      live = false;
    };
  }, [billId]);

  const docUrl: string | null = bill?.documentUrl || null;
  useEffect(() => {
    if (!billId) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [billId, onClose]);

  if (!billId) return null;

  const run = async (call: () => Promise<any>, message: (res: any) => string, fallback: string) => {
    setBusy(true);
    setError(null);
    try {
      const res = await call();
      onChanged(message(res));
    } catch (err) {
      setError(serverMessage(err, fallback));
      setBusy(false);
    }
  };

  const state = bill ? billState(bill) : null;
  const items: any[] = Array.isArray(bill?.items) ? bill.items : [];
  const live = state && state !== 'cancelled';

  return (
    <div className="fixed inset-0 z-50 !m-0 flex justify-end bg-black/60" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Bill details"
        className={`flex h-full w-full flex-col overflow-hidden bg-white text-slate-900 shadow-2xl dark:bg-[#181B26] dark:text-slate-100 ${docUrl ? 'max-w-5xl' : 'max-w-2xl'}`}
      >
        <header className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-[#2A3042]">
          <div className="min-w-0">
            <h2 className="truncate text-lg font-bold">{bill ? bill.invoiceNumber || 'Draft bill' : 'Bill'}</h2>
            {bill && (
              <p className="truncate text-sm text-slate-600 dark:text-slate-400">
                {bill.vendorName} · GSTIN {bill.vendorGstin || 'not given'}
              </p>
            )}
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-white/5">
            <X size={18} />
          </button>
        </header>

        {error && (
          <p role="alert" className="mx-5 mt-4 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-500/40 dark:bg-red-500/10 dark:text-red-200">
            {error}
          </p>
        )}

        {!bill ? (
          !error && (
            <div className="flex-1 py-20 text-center text-sm text-slate-500">
              <RefreshCw size={20} className="mx-auto mb-2 animate-spin text-crm-blue" aria-hidden="true" />
              Opening the bill...
            </div>
          )
        ) : (
          <div className={`flex-1 overflow-y-auto ${docUrl ? 'lg:grid lg:grid-cols-2 lg:overflow-hidden' : ''}`}>
            {docUrl && (
              <div className="border-b border-slate-200 bg-slate-50 p-4 dark:border-[#2A3042] dark:bg-[#0F1117] lg:overflow-auto lg:border-b-0 lg:border-r">
                <BillFile url={docUrl} label={`Uploaded file for bill ${bill.invoiceNumber}`} />
              </div>
            )}

            <div className="space-y-5 p-5 lg:overflow-y-auto">
              {bill.needsPaymentCheck && (
                <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-100">
                  <p className="font-bold">Was this bill really paid?</p>
                  <p className="mt-1">The old form marked every bill as paid. No payment is recorded for this one.</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button type="button" disabled={busy} className={btn} onClick={() => run(() => inventoryApi.checkBillPayment(bill.id, true), () => 'Marked as paid.', 'Could not save your answer.')}>
                      Yes, it was paid
                    </button>
                    <button type="button" disabled={busy} className={btn} onClick={() => run(() => inventoryApi.checkBillPayment(bill.id, false), () => 'Moved to "To pay".', 'Could not save your answer.')}>
                      No, still to pay
                    </button>
                  </div>
                </div>
              )}

              {live && (
                <div className="flex flex-wrap gap-2">
                  {bill.balance > 0 && bill.supplierId && (
                    <button type="button" onClick={() => onPay(bill)} className="btn-primary inline-flex items-center gap-1.5 px-4 py-2 text-sm font-bold">
                      <IndianRupee size={14} aria-hidden="true" /> Record payment
                    </button>
                  )}
                  {bill.billType !== 'freight' && (
                    <button type="button" onClick={() => onEdit(bill)} className={btn}>
                      <Pencil size={14} aria-hidden="true" /> {state === 'draft' ? 'Finish draft' : 'Edit'}
                    </button>
                  )}
                  <button type="button" onClick={() => onView(bill)} className={btn}>
                    <Eye size={14} aria-hidden="true" /> View and print
                  </button>
                </div>
              )}

              <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
                {[
                  ['Status', state ? BILL_STATE_LABEL[state] : ''],
                  ['Bill date', billDay(bill) || 'Not given'],
                  ['Due date', dueDay(bill) || 'Not set'],
                  ['Total', inr(bill.grandTotal)],
                  ['Paid', state === 'draft' || state === 'cancelled' ? '-' : inr(bill.paidAmount)],
                  ['Balance', state === 'draft' || state === 'cancelled' ? '-' : inr(bill.balance)],
                ].map(([k, v]) => (
                  <div key={k}>
                    <dt className="text-xs text-slate-500 dark:text-slate-400">{k}</dt>
                    <dd className="font-semibold tabular-nums">{v}</dd>
                  </div>
                ))}
              </dl>
              {bill.cancelReason && <p className="text-sm">Reason for cancelling: {bill.cancelReason}</p>}

              <section>
                <h3 className="mb-2 text-sm font-bold">Items</h3>
                <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-[#2A3042]">
                  <table className="w-full text-sm">
                    <thead className="bg-slate-50 text-left text-xs dark:bg-[#141722]">
                      <tr>
                        <th className="px-3 py-2">Item</th>
                        <th className="px-3 py-2 text-right">Qty</th>
                        <th className="px-3 py-2 text-right">Rate</th>
                        <th className="px-3 py-2 text-right">GST</th>
                        <th className="px-3 py-2 text-right">Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 tabular-nums dark:divide-[#2A3042]">
                      {items.map((i, n) => {
                        const rate = Number(i.unitPrice ?? i.unitRate ?? 0);
                        const gst = Number(i.taxRate ?? bill.taxRate ?? 0);
                        return (
                          <tr key={n}>
                            <td className="px-3 py-2">
                              {i.name || i.skuCode || 'Item'}
                              {i.hsnCode && <span className="block text-xs text-slate-500">HSN {i.hsnCode}</span>}
                            </td>
                            <td className="px-3 py-2 text-right">{i.quantity} {i.unit || ''}</td>
                            <td className="px-3 py-2 text-right">{inr(rate)}</td>
                            <td className="px-3 py-2 text-right">{gst}%</td>
                            <td className="px-3 py-2 text-right">{inr(Number(i.total ?? Number(i.quantity) * rate * (1 + gst / 100)))}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <dl className="ml-auto mt-3 max-w-xs space-y-1 text-sm tabular-nums">
                  {(
                    [
                      ['Before GST', bill.subtotal],
                      ['CGST', bill.cgst],
                      ['SGST', bill.sgst],
                      ['IGST', bill.igst],
                      ['Other charges', bill.otherCharges],
                      ['Round-off', bill.roundOff],
                    ] as [string, number][]
                  )
                    .filter(([, v], n) => n === 0 || Number(v))
                    .map(([k, v]) => (
                      <div key={k} className="flex justify-between">
                        <dt>{k}</dt>
                        <dd>{inr(v)}</dd>
                      </div>
                    ))}
                  <div className="flex justify-between border-t border-slate-200 pt-1 font-bold dark:border-[#2A3042]">
                    <dt>Total</dt>
                    <dd>{inr(bill.grandTotal)}</dd>
                  </div>
                </dl>
              </section>

              {bill.notes && (
                <section>
                  <h3 className="mb-1 text-sm font-bold">Notes</h3>
                  <p className="whitespace-pre-wrap text-sm">{bill.notes}</p>
                </section>
              )}

              <section>
                <h3 className="mb-1 text-sm font-bold">Payments</h3>
                {bill.payments?.length ? (
                  <ul className="space-y-1 text-sm">
                    {bill.payments.map((p: any) => (
                      <li key={p.id} className="flex justify-between gap-3">
                        <span>{String(p.date).slice(0, 10)} · {p.method || 'Payment'} {p.number ? `(${p.number})` : ''}</span>
                        <span className="font-semibold tabular-nums">{inr(p.amount)}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-slate-500">No payments recorded.</p>
                )}
              </section>

              <section>
                <h3 className="mb-1 text-sm font-bold">History</h3>
                <ul className="space-y-2 text-sm">
                  {(bill.history || []).map((h: any) => (
                    <li key={h.id}>
                      <span className="font-semibold">{ACTION_LABEL[h.action] || h.action}</span> by {h.by || 'someone'},{' '}
                      {new Date(h.at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}
                      {changes(h).map((c) => (
                        <span key={c} className="block text-xs text-slate-600 dark:text-slate-400">{c}</span>
                      ))}
                    </li>
                  ))}
                  {!bill.history?.length && (
                    <li className="text-slate-500">Entered {String(bill.createdAt).slice(0, 10)}{bill.createdByName ? ` by ${bill.createdByName}` : ''}.</li>
                  )}
                </ul>
              </section>

              {live &&
                (cancelling ? (
                  <div className="rounded-xl border border-red-300 bg-red-50 p-4 text-sm text-red-900 dark:border-red-500/40 dark:bg-red-500/10 dark:text-red-100">
                    <p className="font-bold">{state === 'draft' ? 'Delete this draft?' : 'Cancel this bill?'}</p>
                    {state !== 'draft' && (
                      <>
                        <p className="mt-1">
                          {bill.stockTracked
                            ? 'Its stock and ledger entry are taken back. The bill stays in the Cancelled tab.'
                            : bill.billType === 'freight'
                              ? 'Its ledger entry is taken back and its shipments can be billed again.'
                              : 'Its ledger entry is taken back. This is an older bill, so you need to correct its stock yourself.'}
                        </p>
                        <label className="mt-3 block font-semibold" htmlFor="cancel-reason">Reason</label>
                        <input
                          id="cancel-reason"
                          maxLength={300}
                          value={reason}
                          onChange={(e) => setReason(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-red-300 bg-white px-3 py-2 text-slate-900 dark:border-red-500/40 dark:bg-[#141722] dark:text-white"
                        />
                      </>
                    )}
                    <div className="mt-3 flex gap-2">
                      <button type="button" disabled={busy} onClick={() => setCancelling(false)} className={btn}>Keep it</button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => run(() => inventoryApi.cancelPurchaseBill(bill.id, reason.trim() || undefined), (r) => r.data?.message || 'Bill cancelled.', 'The bill could not be cancelled.')}
                        className="rounded-lg bg-red-600 px-4 py-2 font-bold text-white hover:bg-red-500 disabled:opacity-50"
                      >
                        {busy ? 'Working...' : state === 'draft' ? 'Delete draft' : 'Cancel bill'}
                      </button>
                    </div>
                  </div>
                ) : (
                  <button type="button" onClick={() => setCancelling(true)} className="text-sm font-semibold text-red-600 hover:underline dark:text-red-400">
                    {state === 'draft' ? 'Delete draft' : 'Cancel bill'}
                  </button>
                ))}
            </div>
          </div>
        )}
      </aside>
    </div>
  );
}
