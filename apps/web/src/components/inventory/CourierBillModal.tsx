import React, { useEffect, useMemo, useState } from 'react';
import { Truck, X, RefreshCw } from 'lucide-react';
import { ordersApi } from '../../services/api';

interface UnbilledCharge {
  id: string;
  shipmentNumber: string;
  trackingNumber: string;
  courierName: string;
  dispatchedAt: string;
  orderNumber?: string;
  customerName?: string;
  courierCharge: number;
  courierGstRate?: number | null;
  supplierId: string;
  supplierName?: string;
}

const inr = (n: number) => `₹${Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/**
 * Enter a courier's (usually monthly) invoice by ticking the shipments it covers.
 * Saves one freight bill to that courier's account in Party Ledger; stock is not touched.
 */
export function CourierBillModal({ isOpen, onClose, onSaved }: { isOpen: boolean; onClose: () => void; onSaved: () => void }) {
  const [charges, setCharges] = useState<UnbilledCharge[]>([]);
  const [loading, setLoading] = useState(false);
  const [supplierId, setSupplierId] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [invoiceDate, setInvoiceDate] = useState(new Date().toISOString().slice(0, 10));
  const [billTotal, setBillTotal] = useState('');
  const [totalTouched, setTotalTouched] = useState(false);
  const [gstRate, setGstRate] = useState('18');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    setPicked(new Set());
    setInvoiceNumber('');
    setInvoiceDate(new Date().toISOString().slice(0, 10));
    setBillTotal('');
    setTotalTouched(false);
    setLoading(true);
    ordersApi
      .listUnbilledCourierCharges()
      .then(({ data }) => {
        const list: UnbilledCharge[] = Array.isArray(data) ? data : [];
        setCharges(list);
        const first = list[0]?.supplierId || '';
        setSupplierId(first);
      })
      .catch((e) => setError(e?.response?.data?.message || 'Could not load courier charges'))
      .finally(() => setLoading(false));
  }, [isOpen]);

  const couriers = useMemo(() => {
    const m = new Map<string, { id: string; name: string; count: number; total: number }>();
    for (const c of charges) {
      const cur = m.get(c.supplierId) || { id: c.supplierId, name: c.supplierName || c.courierName, count: 0, total: 0 };
      cur.count += 1;
      cur.total += Number(c.courierCharge) || 0;
      m.set(c.supplierId, cur);
    }
    return [...m.values()];
  }, [charges]);

  const rows = charges.filter((c) => c.supplierId === supplierId);
  const pickedTotal = Math.round(rows.filter((r) => picked.has(r.id)).reduce((t, r) => t + Number(r.courierCharge), 0) * 100) / 100;

  useEffect(() => {
    if (!totalTouched) setBillTotal(pickedTotal > 0 ? String(pickedTotal) : '');
  }, [pickedTotal, totalTouched]);

  useEffect(() => {
    // switching courier starts the ticks over, and picks up the GST rate used on its shipments
    setPicked(new Set());
    setTotalTouched(false);
    const r = charges.find((c) => c.supplierId === supplierId);
    if (r?.courierGstRate != null) setGstRate(String(r.courierGstRate));
  }, [supplierId, charges]);

  const toggle = (id: string) =>
    setPicked((p) => {
      const n = new Set(p);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const allPicked = rows.length > 0 && rows.every((r) => picked.has(r.id));
  const total = Number(billTotal);
  const diff = Math.round((total - pickedTotal) * 100) / 100;

  const save = async () => {
    setError(null);
    if (!supplierId) return setError('Choose the courier.');
    if (picked.size === 0) return setError('Tick the shipments this bill covers.');
    if (!invoiceNumber.trim()) return setError('Enter the courier invoice number.');
    if (!(total > 0)) return setError('Enter the bill total.');
    setSaving(true);
    try {
      await ordersApi.createCourierBill({
        supplierId,
        invoiceNumber: invoiceNumber.trim(),
        invoiceDate,
        shipmentIds: [...picked],
        grandTotal: total,
        gstRate: Number(gstRate),
      });
      onSaved();
      onClose();
    } catch (e: any) {
      const msg = e?.response?.data?.message;
      setError(Array.isArray(msg) ? msg.join(', ') : msg || e.message);
    } finally {
      setSaving(false);
    }
  };

  if (!isOpen) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="courier-bill-title">
      <div className="bg-white dark:bg-[#181B26] border border-slate-200 dark:border-[#2A3042] rounded-2xl w-full max-w-2xl shadow-2xl overflow-hidden max-h-[92vh] flex flex-col">
        <div className="p-5 border-b border-slate-200 dark:border-[#2A3042] bg-slate-50 dark:bg-[#1E2230] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-crm-teal/20 text-crm-teal flex items-center justify-center"><Truck size={20} /></div>
            <div>
              <h2 id="courier-bill-title" className="text-base font-bold text-slate-950 dark:text-white">Courier Bill</h2>
              <p className="text-xs text-slate-500">Tick the shipments on the courier&apos;s invoice. It goes to their account in Party Ledger.</p>
            </div>
          </div>
          <button aria-label="Close" type="button" onClick={onClose} className="w-7 h-7 rounded-lg hover:bg-slate-200 dark:hover:bg-white/10 text-slate-700 dark:text-slate-400 flex items-center justify-center">
            <X size={16} />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto">
          {loading ? (
            <p className="text-xs text-slate-500 flex items-center gap-2"><RefreshCw size={14} className="animate-spin" /> Loading courier charges…</p>
          ) : couriers.length === 0 ? (
            <div className="text-center py-8">
              <p className="text-sm font-bold text-slate-900 dark:text-white">No courier charges waiting for a bill</p>
              <p className="text-xs text-slate-500 mt-1">Enter the courier charge when you create a shipment (choose &quot;Courier sends a bill later&quot;). It will show here.</p>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="label" htmlFor="cb-courier">Courier</label>
                  <select id="cb-courier" className="input text-xs" value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
                    {couriers.map((c) => (
                      <option key={c.id} value={c.id}>{c.name} · {c.count} unbilled · {inr(c.total)}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="label" htmlFor="cb-number">Courier invoice no. *</label>
                  <input id="cb-number" className="input text-xs font-mono" maxLength={60} value={invoiceNumber} onChange={(e) => setInvoiceNumber(e.target.value)} placeholder="As printed on their bill" />
                </div>
                <div>
                  <label className="label" htmlFor="cb-date">Invoice date</label>
                  <input id="cb-date" type="date" className="input text-xs" value={invoiceDate} onChange={(e) => setInvoiceDate(e.target.value)} />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="label" htmlFor="cb-total">Bill total (₹)</label>
                    <input id="cb-total" type="number" min="0" step="0.01" className="input text-xs font-mono" value={billTotal}
                      onChange={(e) => { setBillTotal(e.target.value); setTotalTouched(true); }} />
                  </div>
                  <div>
                    <label className="label" htmlFor="cb-gst">GST</label>
                    <select id="cb-gst" className="input text-xs" value={gstRate} onChange={(e) => setGstRate(e.target.value)}>
                      <option value="18">18%</option><option value="12">12%</option><option value="5">5%</option><option value="0">None</option>
                    </select>
                  </div>
                </div>
              </div>

              <div className="border border-slate-200 dark:border-[#2A3042] rounded-xl overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 dark:bg-[#1E2230] text-slate-700 dark:text-slate-300">
                    <tr>
                      <th className="px-3 py-2 text-left w-8">
                        <input type="checkbox" aria-label="Tick all shipments" checked={allPicked}
                          onChange={() => setPicked(allPicked ? new Set() : new Set(rows.map((r) => r.id)))} />
                      </th>
                      <th className="px-3 py-2 text-left">Date</th>
                      <th className="px-3 py-2 text-left">Shipment / AWB</th>
                      <th className="px-3 py-2 text-left">Order · Customer</th>
                      <th className="px-3 py-2 text-right">Charge</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-[#2A3042]/50">
                    {rows.map((r) => (
                      <tr key={r.id} className="cursor-pointer hover:bg-slate-50 dark:hover:bg-white/[0.03]" onClick={() => toggle(r.id)}>
                        <td className="px-3 py-2">
                          <input type="checkbox" aria-label={`Include shipment ${r.shipmentNumber}`} checked={picked.has(r.id)} onChange={() => toggle(r.id)} onClick={(e) => e.stopPropagation()} />
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap text-slate-600 dark:text-slate-400">{new Date(r.dispatchedAt).toLocaleDateString('en-IN')}</td>
                        <td className="px-3 py-2 font-mono">
                          <div className="font-bold text-slate-900 dark:text-white">{r.shipmentNumber}</div>
                          <div className="text-slate-500">{r.trackingNumber}</div>
                        </td>
                        <td className="px-3 py-2">
                          <div className="font-mono text-slate-800 dark:text-slate-200">{r.orderNumber || '—'}</div>
                          <div className="text-slate-500 truncate max-w-[200px]">{r.customerName || ''}</div>
                        </td>
                        <td className="px-3 py-2 text-right font-mono font-bold text-slate-900 dark:text-white">{inr(r.courierCharge)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="text-xs text-slate-700 dark:text-slate-300 flex flex-wrap gap-x-4 gap-y-1">
                <span>Ticked: <strong>{picked.size}</strong> {picked.size === 1 ? 'shipment' : 'shipments'}, <strong>{inr(pickedTotal)}</strong></span>
                {picked.size > 0 && total > 0 && Math.abs(diff) >= 0.01 && (
                  <span className="text-amber-700 dark:text-amber-300 font-bold">
                    Courier bill is {inr(Math.abs(diff))} {diff > 0 ? 'more' : 'less'} than the charges you recorded. Check before saving.
                  </span>
                )}
              </div>
            </>
          )}

          {error && <p className="text-xs font-bold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-500/10 rounded-lg p-2.5" role="alert">{error}</p>}
        </div>

        <div className="p-4 border-t border-slate-200 dark:border-[#2A3042] flex justify-end gap-2 shrink-0">
          <button type="button" onClick={onClose} className="btn-ghost text-xs">Cancel</button>
          <button type="button" onClick={save} disabled={saving || loading || couriers.length === 0}
            className="btn bg-crm-teal hover:bg-crm-teal-hover text-black font-bold text-xs px-5 disabled:opacity-50">
            {saving ? 'Saving…' : 'Save Courier Bill'}
          </button>
        </div>
      </div>
    </div>
  );
}
