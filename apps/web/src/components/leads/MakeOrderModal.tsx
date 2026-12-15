/** "Convert to Order" on a lead: choose the quotation the customer agreed to, and the order is made from it. */
import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ShoppingBag } from 'lucide-react';
import { quotationsApi } from '../../services/api';
import type { Lead } from '../../types';
import { AccessibleModal } from '../common/AccessibleModal';
import { ErrorNote, Loading, dayOf, mainBtn, plainBtn, serverMessage } from '../inventory/inventoryUi';

interface Quote {
  id: string;
  quoteNumber: string;
  status: string;
  totalAmount: number;
  createdAt: string;
  order: { id: string; orderNumber: string } | null;
  invoice: { id: string; invoiceNumber: string } | null;
}
const rupees = (n: number) => `₹${Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function MakeOrderModal({ lead, onClose, onDone, onCreateQuote }: { lead: Lead; onClose: () => void; onDone: () => void; onCreateQuote: () => void }) {
  const [quotes, setQuotes] = useState<Quote[] | null>(null);
  const [chosen, setChosen] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [order, setOrder] = useState<string | null>(null); // the number of the order made just now

  useEffect(() => {
    let live = true;
    quotationsApi
      .list({ leadId: lead.id, limit: 100 })
      .then((r) => {
        if (!live) return;
        const all: Quote[] = r.data.items;
        const open = all.filter((q) => !q.order && !q.invoice && q.status !== 'rejected');
        setQuotes(all);
        setChosen((open.find((q) => q.status === 'approved') || open[0])?.id || '');
      })
      .catch((err) => live && setError(serverMessage(err, 'The quotations could not be loaded.')));
    return () => {
      live = false;
    };
  }, [lead.id]);

  const quote = quotes?.find((q) => q.id === chosen);
  const open = quotes?.filter((q) => !q.order && !q.invoice && q.status !== 'rejected') || [];
  const used = quotes?.filter((q) => q.order || q.invoice) || [];

  const make = async () => {
    if (!quote) return;
    setSaving(true);
    setError(null);
    try {
      if (quote.status !== 'approved') await quotationsApi.updateStatus(quote.id, 'approved');
      const { data } = await quotationsApi.convertToOrder(quote.id);
      setOrder(data.orderNumber);
      onDone();
    } catch (err) {
      setError(serverMessage(err, 'The order could not be made.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <AccessibleModal isOpen onClose={onClose} title="Make an order" subtitle={lead.customerName} icon={<ShoppingBag size={18} />} maxWidth="max-w-md">
      <div className="space-y-4 p-4 text-sm text-slate-800 dark:text-slate-200 sm:p-5">
        <ErrorNote>{error}</ErrorNote>
        {order ? (
          <>
            <p role="status" className="text-base"><b>Order {order} is ready.</b> The lead is now Won.</p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={onClose} className={plainBtn}>Close</button>
              <Link to={`/orders?search=${encodeURIComponent(order)}`} className={mainBtn}>Open the order</Link>
            </div>
          </>
        ) : !quotes ? (
          !error && <Loading label="Loading..." />
        ) : open.length ? (
          <>
            <fieldset className="space-y-2">
              <legend className="mb-2 font-semibold">{open.length > 1 ? 'Which quotation did the customer agree to?' : 'From this quotation:'}</legend>
              {open.map((q) => (
                <label key={q.id} className={`flex cursor-pointer items-center gap-3 rounded-xl border px-3 py-2.5 ${chosen === q.id ? 'border-crm-blue bg-crm-blue/5' : 'border-slate-200 dark:border-[#2A3042]'}`}>
                  <input type="radio" name="quotation" checked={chosen === q.id} onChange={() => setChosen(q.id)} className="accent-crm-blue" />
                  <span className="min-w-0 flex-1"><b className="block text-slate-900 dark:text-white">{q.quoteNumber}</b><span className="text-xs text-slate-600 dark:text-slate-400">{dayOf(q.createdAt)} · {q.status}</span></span>
                  <b className="tabular-nums text-slate-900 dark:text-white">{rupees(q.totalAmount)}</b>
                </label>
              ))}
            </fieldset>
            {quote && quote.status !== 'approved' && <p className="rounded-lg bg-amber-50 px-3 py-2 text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">This quotation is not approved yet. Go on only if the customer said yes: it is approved now.</p>}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={onClose} className={plainBtn}>Cancel</button>
              <button type="button" onClick={() => void make()} disabled={saving || !quote} className={mainBtn}>{saving ? 'Making it' : quote && quote.status !== 'approved' ? 'Approve and make order' : 'Make order'}</button>
            </div>
          </>
        ) : (
          <>
            {used.length ? (
              <ul className="space-y-1.5">
                {used.map((q) => (
                  <li key={q.id}>
                    {q.quoteNumber} already became{' '}
                    {q.order ? <Link to={`/orders?search=${encodeURIComponent(q.order.orderNumber)}`} className="font-bold text-crm-blue hover:underline">order {q.order.orderNumber}</Link> : <b>invoice {q.invoice?.invoiceNumber}</b>}.
                  </li>
                ))}
              </ul>
            ) : (
              <p>An order is made from a quotation. This customer has none yet.</p>
            )}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={onClose} className={plainBtn}>Close</button>
              <button type="button" onClick={onCreateQuote} className={mainBtn}>{used.length ? 'New quotation' : 'Make a quotation'}</button>
            </div>
          </>
        )}
      </div>
    </AccessibleModal>
  );
}
