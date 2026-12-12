/**
 * The one form for purchase bills: new bill, draft, or edit. Opened from Bills, Inventory and Suppliers.
 * The server works out and stores the totals; the figures here are the same sums, shown while typing.
 */
import { ProjectSelect } from '../projects/ProjectSelect';
import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Paperclip, Plus, Receipt, RefreshCw, Trash2, X } from 'lucide-react';
import { fetchPrivateFileBlobUrl, inventoryApi, suppliersApi } from '../../services/api';
import { billTotals, inr, isInterState, lineAmounts, round2, serverMessage, todayLocal } from '../../utils/billTotals';
import { GST_STATE_CODE_BY_NAME } from '../../utils/taxValidation';

interface Line {
  key: number;
  kind: 'goods' | 'service';
  skuId: string;
  skuCode: string;
  name: string;
  hsnCode: string;
  unit: string;
  quantity: string;
  unitPrice: string;
  discountPct: string;
  taxRate: string;
  project: string;
  positionId: string;
}

export interface BillFormPrefill {
  supplierId?: string;
  line?: Partial<Omit<Line, 'key'>>;
}

interface FormData {
  company: { gstin: string | null; state: string | null };
  suppliers: any[];
  skus: any[];
  warehouses: { id: string; name: string }[];
  projects: string[];
}

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onSaved: (bill: any) => void;
  /** Bill to edit; leave out for a new one */
  bill?: any | null;
  prefill?: BillFormPrefill | null;
}

const GST_RATES = [0, 0.25, 3, 5, 12, 18, 28, 40];
const UNITS = ['Nos', 'Pcs', 'Set', 'Box', 'Pack', 'Pair', 'Roll', 'Mtr', 'Kg', 'Gm', 'Ltr', 'Hrs', 'Job'];
const STATES = Object.keys(GST_STATE_CODE_BY_NAME)
  .filter((s) => s !== 'daman and diu' && s !== 'dadra and nagar haveli')
  .sort()
  .map((s) => s.replace(/\b\w/g, (c) => c.toUpperCase()).replace(/\bAnd\b/g, 'and'));

const field =
  'w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-900 placeholder-slate-400 focus:border-crm-blue focus:outline-none dark:border-[#2A3042] dark:bg-[#141722] dark:text-white';
const labelCls = 'mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300';

let nextKey = 1;
const emptyLine = (over: Partial<Line> = {}): Line => ({
  key: nextKey++,
  kind: 'goods',
  skuId: '',
  skuCode: '',
  name: '',
  hsnCode: '',
  unit: 'Nos',
  quantity: '1',
  unitPrice: '',
  discountPct: '',
  taxRate: '18',
  project: 'General Inventory',
  positionId: '',
  ...over,
});

const num = (s: string) => Number(s) || 0;
const numbers = (l: Line) => ({
  quantity: num(l.quantity),
  unitPrice: num(l.unitPrice),
  discountPct: num(l.discountPct),
  taxRate: num(l.taxRate),
});

export function BillFormModal({ isOpen, onClose, onSaved, bill, prefill }: Props) {
  const [data, setData] = useState<FormData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [supplierId, setSupplierId] = useState('');
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [invoiceDate, setInvoiceDate] = useState(todayLocal());
  const [dueDate, setDueDate] = useState('');
  const [dueTouched, setDueTouched] = useState(false);
  const [taxType, setTaxType] = useState<'auto' | 'cgst_sgst' | 'igst'>('auto');
  const [warehouseId, setWarehouseId] = useState('');
  const [lines, setLines] = useState<Line[]>([emptyLine()]);
  const [otherCharges, setOtherCharges] = useState('');
  const [roundOff, setRoundOff] = useState('');
  const [printedTotal, setPrintedTotal] = useState('');
  const [notes, setNotes] = useState('');
  const [documentUrl, setDocumentUrl] = useState('');
  const [documentName, setDocumentName] = useState('');
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState<'draft' | 'posted' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const [newSupplier, setNewSupplier] = useState<null | { name: string; gstin: string; state: string; paymentTermsDays: string }>(null);
  const [savingSupplier, setSavingSupplier] = useState(false);

  const isPosted = bill?.status === 'posted';

  const load = async () => {
    setLoadError(null);
    try {
      const res = await inventoryApi.getBillFormData();
      setData(res.data);
      return res.data as FormData;
    } catch (err) {
      setLoadError(serverMessage(err, 'Could not open the bill form.'));
      return null;
    }
  };

  // Fill the form each time it opens
  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    setDirty(false);
    setConfirmClose(false);
    setNewSupplier(null);
    setPrintedTotal('');
    setSaving(null);
    setUploading(false);
    let live = true;
    void load().then((d) => {
      if (!live || !d) return;
      if (bill) {
        const items: any[] = Array.isArray(bill.items) ? bill.items : [];
        setSupplierId(bill.supplierId || '');
        setInvoiceNumber(bill.invoiceNumber || '');
        setInvoiceDate(String(bill.invoiceDateReal || bill.invoiceDate || '').slice(0, 10));
        setDueDate(bill.dueDate ? String(bill.dueDate).slice(0, 10) : '');
        setDueTouched(Boolean(bill.dueDate));
        setWarehouseId(items.find((i) => i.warehouseId)?.warehouseId || '');
        setOtherCharges(bill.otherCharges ? String(bill.otherCharges) : '');
        setRoundOff(bill.roundOff ? String(bill.roundOff) : '');
        setNotes(bill.notes || '');
        setDocumentUrl(bill.documentUrl || '');
        setDocumentName(bill.documentUrl ? 'Attached scan' : '');
        const supplier = d.suppliers.find((s) => s.id === bill.supplierId);
        const auto = isInterState(d.company, supplier);
        const hasTax = Number(bill.totalTax) > 0;
        const was = Number(bill.igst) > 0;
        setTaxType(hasTax && was !== auto ? (was ? 'igst' : 'cgst_sgst') : 'auto');
        setLines(
          items.length
            ? items.map((i) => {
                const sku = d.skus.find((s) => s.id === i.skuId);
                return emptyLine({
                  kind: i.kind === 'service' ? 'service' : 'goods',
                  skuId: i.skuId || '',
                  skuCode: i.skuCode || sku?.skuCode || '',
                  name: i.name || sku?.name || i.skuCode || '',
                  hsnCode: i.hsnCode || sku?.hsnCode || '',
                  unit: i.unit || 'Nos',
                  quantity: String(i.quantity ?? 1),
                  unitPrice: String(i.unitPrice ?? i.unitRate ?? ''),
                  discountPct: i.discountPct ? String(i.discountPct) : '',
                  taxRate: String(i.taxRate ?? bill.taxRate ?? 18),
                  project: i.project || bill.project || 'General Inventory',
                  positionId: i.positionId || '',
                });
              })
            : [emptyLine()],
        );
        return;
      }
      setSupplierId(prefill?.supplierId || '');
      setInvoiceNumber('');
      setInvoiceDate(todayLocal());
      setDueDate('');
      setDueTouched(false);
      setTaxType('auto');
      setWarehouseId('');
      setLines([emptyLine(prefill?.line)]);
      setOtherCharges('');
      setRoundOff('');
      setNotes('');
      setDocumentUrl('');
      setDocumentName('');
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, bill?.id]);

  const supplier = useMemo(() => data?.suppliers.find((s) => s.id === supplierId) || null, [data, supplierId]);

  // Due date follows the supplier's payment terms until someone types one
  useEffect(() => {
    if (dueTouched || !invoiceDate) return;
    if (supplier?.paymentTermsDays == null) {
      setDueDate('');
      return;
    }
    const d = new Date(`${invoiceDate}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + supplier.paymentTermsDays);
    setDueDate(d.toISOString().slice(0, 10));
  }, [supplier, invoiceDate, dueTouched]);

  const autoInter = isInterState(data?.company, supplier);
  const interState = taxType === 'auto' ? autoInter : taxType === 'igst';
  const totals = billTotals(lines.map(numbers), interState, num(otherCharges), num(roundOff));
  const mismatch = printedTotal !== '' && Math.abs(num(printedTotal) - totals.total) > 0.01;

  const requestClose = () => {
    if (saving) return;
    if (dirty && !confirmClose) setConfirmClose(true);
    else onClose();
  };

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') requestClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (!isOpen) return null;

  const touch = () => {
    setDirty(true);
    setConfirmClose(false);
  };
  const patchLine = (key: number, patch: Partial<Line>) => {
    touch();
    setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  };

  const onItemName = (l: Line, value: string) => {
    const v = value.trim().toLowerCase();
    const sku = v ? data?.skus.find((s) => s.name.toLowerCase() === v || s.skuCode.toLowerCase() === v) : null;
    if (sku) {
      patchLine(l.key, {
        name: sku.name,
        skuId: sku.id,
        skuCode: sku.skuCode,
        hsnCode: sku.hsnCode || '',
        unit: sku.unit || sku.packageType || 'Nos',
        unitPrice: l.unitPrice || (sku.costPrice ? String(sku.costPrice) : ''),
        taxRate: String(sku.taxRate ?? 18),
        positionId: '',
      });
    } else {
      patchLine(l.key, { name: value, ...(l.skuId ? { skuId: '', skuCode: '', positionId: '' } : {}) });
    }
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      setError('The scan is larger than 10 MB. Attach a smaller file.');
      return;
    }
    touch();
    setUploading(true);
    setError(null);
    try {
      const res = await inventoryApi.uploadPurchaseDocument(file);
      setDocumentUrl(res.data.url);
      setDocumentName(file.name);
    } catch (err) {
      setError(serverMessage(err, 'The scan could not be uploaded. Use a JPG, PNG or PDF file.'));
    } finally {
      setUploading(false);
    }
  };

  const viewScan = async () => {
    const tab = window.open('', '_blank');
    try {
      const url = await fetchPrivateFileBlobUrl(documentUrl);
      if (tab) tab.location.href = url;
    } catch (err) {
      tab?.close();
      setError(serverMessage(err, 'The scan could not be opened.'));
    }
  };

  const saveSupplier = async () => {
    if (!newSupplier?.name.trim()) {
      setError('Enter the supplier name.');
      return;
    }
    setSavingSupplier(true);
    setError(null);
    try {
      const res = await suppliersApi.create({
        name: newSupplier.name.trim(),
        gstin: newSupplier.gstin.trim().toUpperCase() || undefined,
        state: newSupplier.state || undefined,
        paymentTermsDays: newSupplier.paymentTermsDays === '' ? undefined : num(newSupplier.paymentTermsDays),
      });
      const s = res.data;
      setData((d) => (d ? { ...d, suppliers: [...d.suppliers, s].sort((a, b) => a.name.localeCompare(b.name)) } : d));
      setSupplierId(s.id);
      setNewSupplier(null);
      touch();
    } catch (err: any) {
      setError(
        err?.response?.status === 403
          ? 'You do not have permission to add suppliers. Ask your admin to add this one.'
          : serverMessage(err, 'The supplier could not be added.'),
      );
    } finally {
      setSavingSupplier(false);
    }
  };

  const save = async (status: 'draft' | 'posted') => {
    if (saving || uploading) return;
    const used = lines.filter((l) => l.name.trim() || num(l.unitPrice) > 0);
    if (status === 'posted') {
      const problem = !supplierId
        ? 'Choose the supplier.'
        : !invoiceNumber.trim()
          ? "Enter the bill number printed on the supplier's bill."
          : !invoiceDate
            ? 'Enter the bill date.'
            : !used.length
              ? 'Add at least one item.'
              : used.some((l) => !l.name.trim())
                ? 'Every item needs a name.'
                : used.some((l) => num(l.quantity) <= 0)
                  ? 'Every item needs a quantity more than 0.'
                  : null;
      if (problem) {
        setError(problem);
        return;
      }
    }
    setSaving(status);
    setError(null);
    const payload = {
      status,
      supplierId: supplierId || undefined,
      invoiceNumber: invoiceNumber.trim() || undefined,
      invoiceDate: invoiceDate || undefined,
      dueDate: dueDate || undefined,
      taxType: taxType === 'auto' ? undefined : taxType,
      warehouseId: warehouseId || undefined,
      otherCharges: num(otherCharges),
      roundOff: num(roundOff),
      documentUrl: documentUrl || undefined,
      notes: notes.trim() || undefined,
      items: used.map((l) => ({
        kind: l.kind,
        skuId: l.skuId || undefined,
        skuCode: l.skuCode.trim() || undefined,
        name: l.name.trim(),
        hsnCode: l.hsnCode.trim() || undefined,
        unit: l.unit || undefined,
        ...numbers(l),
        project: l.project || undefined,
        positionId: l.positionId || undefined,
      })),
    };
    try {
      const res = bill ? await inventoryApi.updatePurchaseBill(bill.id, payload) : await inventoryApi.createPurchaseBill(payload);
      onSaved(res.data);
      onClose();
    } catch (err) {
      setError(serverMessage(err, 'The bill was not saved. Please try again.'));
      setSaving(null);
    }
  };

  const title = bill ? (bill.status === 'draft' ? 'Finish draft bill' : `Edit bill ${bill.invoiceNumber}`) : 'New purchase bill';

  return (
    <div className="fixed inset-0 z-[60] flex items-start justify-center overflow-y-auto bg-black/70 p-2 backdrop-blur-sm sm:p-6">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="flex w-full max-w-6xl flex-col rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-2xl dark:border-[#2A3042] dark:bg-[#181B26] dark:text-slate-100"
      >
        <header className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-[#2A3042] sm:px-6">
          <h2 className="flex items-center gap-2 text-lg font-bold">
            <Receipt size={18} className="text-crm-blue" aria-hidden="true" /> {title}
          </h2>
          <button type="button" onClick={requestClose} aria-label="Close" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-white/5">
            <X size={18} />
          </button>
        </header>

        {!data ? (
          <div className="px-6 py-16 text-center text-sm text-slate-600 dark:text-slate-400">
            {loadError ? (
              <>
                <p>{loadError}</p>
                <button type="button" onClick={() => void load()} className="btn-primary mt-4 px-4 py-2 text-sm font-bold">
                  Try again
                </button>
              </>
            ) : (
              <>
                <RefreshCw size={20} className="mx-auto mb-2 animate-spin text-crm-blue" aria-hidden="true" />
                Opening the form...
              </>
            )}
          </div>
        ) : (
          <div className="space-y-5 px-4 py-4 sm:px-6">
            {isPosted && !bill.stockTracked && (
              <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200">
                This is an older bill. Saving it corrects the bill and the ledger but does not change stock.
              </p>
            )}

            {/* Supplier and dates */}
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="sm:col-span-2">
                <label className={labelCls} htmlFor="bill-supplier">Supplier *</label>
                <div className="flex gap-2">
                  <select
                    id="bill-supplier"
                    className={field}
                    value={supplierId}
                    disabled={Boolean(bill && bill.paidAmount > 0 && !bill.needsPaymentCheck)}
                    onChange={(e) => {
                      touch();
                      setSupplierId(e.target.value);
                    }}
                  >
                    <option value="">Choose a supplier</option>
                    {data.suppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                        {s.gstin ? ` (${s.gstin})` : ''}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => setNewSupplier(newSupplier ? null : { name: '', gstin: '', state: '', paymentTermsDays: '' })}
                    className="shrink-0 rounded-lg border border-slate-300 px-3 text-sm font-semibold hover:bg-slate-100 dark:border-[#2A3042] dark:hover:bg-white/5"
                  >
                    + New
                  </button>
                </div>
                {supplier && !supplier.gstin && (
                  <p className="mt-1 text-xs text-amber-700 dark:text-amber-300">
                    No GSTIN for this supplier. You may not be able to claim the GST on this bill.
                  </p>
                )}
              </div>
              <div>
                <label className={labelCls} htmlFor="bill-number">Bill number *</label>
                <input
                  id="bill-number"
                  className={field}
                  value={invoiceNumber}
                  maxLength={60}
                  placeholder="As printed on the bill"
                  onChange={(e) => {
                    touch();
                    setInvoiceNumber(e.target.value);
                  }}
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className={labelCls} htmlFor="bill-date">Bill date *</label>
                  <input
                    id="bill-date"
                    type="date"
                    className={field}
                    value={invoiceDate}
                    max={todayLocal()}
                    onChange={(e) => {
                      touch();
                      setInvoiceDate(e.target.value);
                    }}
                  />
                </div>
                <div>
                  <label className={labelCls} htmlFor="bill-due">Due date</label>
                  <input
                    id="bill-due"
                    type="date"
                    className={field}
                    value={dueDate}
                    min={invoiceDate || undefined}
                    onChange={(e) => {
                      touch();
                      setDueTouched(true);
                      setDueDate(e.target.value);
                    }}
                  />
                </div>
              </div>
            </div>

            {newSupplier && (
              <div className="grid items-end gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-[#2A3042] dark:bg-[#141722] sm:grid-cols-2 lg:grid-cols-5">
                <div>
                  <label className={labelCls} htmlFor="ns-name">Supplier name *</label>
                  <input id="ns-name" autoFocus className={field} maxLength={100} value={newSupplier.name} onChange={(e) => setNewSupplier({ ...newSupplier, name: e.target.value })} />
                </div>
                <div>
                  <label className={labelCls} htmlFor="ns-gstin">GSTIN</label>
                  <input autoComplete="off" name="gstin" id="ns-gstin" className={`${field} uppercase`} maxLength={15} value={newSupplier.gstin} onChange={(e) => setNewSupplier({ ...newSupplier, gstin: e.target.value })} />
                </div>
                <div>
                  <label className={labelCls} htmlFor="ns-state">State</label>
                  <select id="ns-state" className={field} value={newSupplier.state} onChange={(e) => setNewSupplier({ ...newSupplier, state: e.target.value })}>
                    <option value="">From GSTIN</option>
                    {STATES.map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={labelCls} htmlFor="ns-terms">Pay within (days)</label>
                  <input id="ns-terms" type="number" min={0} max={365} className={field} value={newSupplier.paymentTermsDays} onChange={(e) => setNewSupplier({ ...newSupplier, paymentTermsDays: e.target.value })} />
                </div>
                <button type="button" onClick={saveSupplier} disabled={savingSupplier} className="btn-primary px-4 py-2 text-sm font-bold">
                  {savingSupplier ? 'Adding...' : 'Add supplier'}
                </button>
              </div>
            )}

            {/* Items */}
            <section aria-label="Items">
              <h3 className="mb-2 text-sm font-bold">Items</h3>
              <datalist id="bill-skus">
                {data.skus.map((s) => (
                  <option key={s.id} value={s.name}>
                    {s.skuCode}
                  </option>
                ))}
              </datalist>
              <div className="space-y-3">
                {lines.map((l, i) => {
                  const a = lineAmounts(numbers(l));
                  const rates = GST_RATES.includes(num(l.taxRate)) ? GST_RATES : [...GST_RATES, num(l.taxRate)];
                  const units = UNITS.includes(l.unit) ? UNITS : [l.unit, ...UNITS];
                  return (
                    <div key={l.key} className="rounded-xl border border-slate-200 p-3 dark:border-[#2A3042]">
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-12">
                        <div className="col-span-2 sm:col-span-4 lg:col-span-4">
                          <label className={labelCls} htmlFor={`l-name-${l.key}`}>Item {i + 1}</label>
                          <input id={`l-name-${l.key}`} list="bill-skus" className={field} maxLength={200} placeholder="Type or pick an item" value={l.name} onChange={(e) => onItemName(l, e.target.value)} />
                        </div>
                        <div className="lg:col-span-1">
                          <label className={labelCls} htmlFor={`l-qty-${l.key}`}>Qty</label>
                          <input id={`l-qty-${l.key}`} type="number" min={0} step="any" className={field} value={l.quantity} onChange={(e) => patchLine(l.key, { quantity: e.target.value })} />
                        </div>
                        <div className="lg:col-span-1">
                          <label className={labelCls} htmlFor={`l-unit-${l.key}`}>Unit</label>
                          <select id={`l-unit-${l.key}`} className={field} value={l.unit} onChange={(e) => patchLine(l.key, { unit: e.target.value })}>
                            {units.map((u) => (
                              <option key={u}>{u}</option>
                            ))}
                          </select>
                        </div>
                        <div className="lg:col-span-2">
                          <label className={labelCls} htmlFor={`l-rate-${l.key}`}>Rate before GST</label>
                          <input id={`l-rate-${l.key}`} type="number" min={0} step="any" className={field} value={l.unitPrice} onChange={(e) => patchLine(l.key, { unitPrice: e.target.value })} />
                        </div>
                        <div className="lg:col-span-1">
                          <label className={labelCls} htmlFor={`l-disc-${l.key}`}>Disc %</label>
                          <input id={`l-disc-${l.key}`} type="number" min={0} max={100} step="any" className={field} value={l.discountPct} onChange={(e) => patchLine(l.key, { discountPct: e.target.value })} />
                        </div>
                        <div className="lg:col-span-1">
                          <label className={labelCls} htmlFor={`l-gst-${l.key}`}>GST</label>
                          <select id={`l-gst-${l.key}`} className={field} value={String(num(l.taxRate))} onChange={(e) => patchLine(l.key, { taxRate: e.target.value })}>
                            {rates.map((r) => (
                              <option key={r} value={r}>
                                {r}%
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="col-span-2 flex items-end justify-between gap-2">
                          <div className="min-w-0">
                            <span className={labelCls}>Total</span>
                            <p className="truncate py-2 text-sm font-bold tabular-nums">{inr(a.total)}</p>
                          </div>
                          <button
                            type="button"
                            aria-label={`Remove item ${i + 1}`}
                            disabled={lines.length === 1}
                            onClick={() => {
                              touch();
                              setLines((prev) => prev.filter((x) => x.key !== l.key));
                            }}
                            className="rounded-lg p-2 text-slate-500 hover:bg-red-50 hover:text-red-600 disabled:opacity-30 dark:hover:bg-red-500/20"
                          >
                            <Trash2 size={16} />
                          </button>
                        </div>
                      </div>
                      <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                        <div>
                          <label className={labelCls} htmlFor={`l-kind-${l.key}`}>Type</label>
                          <select id={`l-kind-${l.key}`} className={field} value={l.kind} onChange={(e) => patchLine(l.key, { kind: e.target.value as Line['kind'] })}>
                            <option value="goods">Goods (adds stock)</option>
                            <option value="service">Service or expense</option>
                          </select>
                        </div>
                        <div>
                          <label className={labelCls} htmlFor={`l-hsn-${l.key}`}>{l.kind === 'goods' ? 'HSN' : 'SAC'}</label>
                          <input id={`l-hsn-${l.key}`} inputMode="numeric" maxLength={8} className={field} value={l.hsnCode} onChange={(e) => patchLine(l.key, { hsnCode: e.target.value.replace(/\D/g, '') })} />
                        </div>
                        {l.kind === 'goods' && (
                          <>
                            <div>
                              <label className={labelCls} htmlFor={`l-code-${l.key}`}>Item code</label>
                              <input id={`l-code-${l.key}`} className={field} maxLength={50} placeholder="Made for you if empty" readOnly={Boolean(l.skuId)} value={l.skuCode} onChange={(e) => patchLine(l.key, { skuCode: e.target.value.toUpperCase() })} />
                            </div>
                            <div>
                              <label className={labelCls} htmlFor={`l-proj-${l.key}`}>Project</label>
                              <ProjectSelect id={`l-proj-${l.key}`} by="name" emptyValue="General Inventory" emptyLabel="General Inventory" className={field} value={l.project} onChange={(project) => patchLine(l.key, { project, positionId: '' })} />
                            </div>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
              <button
                type="button"
                onClick={() => {
                  touch();
                  const last = lines[lines.length - 1];
                  setLines((prev) => [...prev, emptyLine({ project: last?.project, taxRate: last?.taxRate })]);
                }}
                className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold hover:bg-slate-100 dark:border-[#2A3042] dark:hover:bg-white/5"
              >
                <Plus size={15} aria-hidden="true" /> Add item
              </button>
            </section>

            {/* Scan, notes and totals */}
            <div className="grid gap-5 lg:grid-cols-2">
              <div className="space-y-4">
                <div>
                  <span className={labelCls}>Scan of the bill</span>
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold focus-within:ring-2 focus-within:ring-crm-blue hover:bg-slate-100 dark:border-[#2A3042] dark:hover:bg-white/5">
                      <Paperclip size={15} aria-hidden="true" />
                      {uploading ? 'Uploading...' : documentUrl ? 'Replace' : 'Attach photo or PDF'}
                      <input
                        type="file"
                        accept="image/jpeg,image/png,application/pdf"
                        className="sr-only"
                        disabled={uploading}
                        onChange={(e) => {
                          void onFile(e.target.files?.[0]);
                          e.target.value = '';
                        }}
                      />
                    </label>
                    {documentUrl && (
                      <>
                        <button type="button" onClick={viewScan} className="max-w-[220px] truncate text-sm font-semibold text-crm-blue hover:underline">
                          {documentName}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            touch();
                            setDocumentUrl('');
                            setDocumentName('');
                          }}
                          className="text-sm text-slate-500 hover:text-red-600"
                        >
                          Remove
                        </button>
                      </>
                    )}
                  </div>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className={labelCls} htmlFor="bill-tax">GST type</label>
                    <select
                      id="bill-tax"
                      className={field}
                      value={taxType}
                      onChange={(e) => {
                        touch();
                        setTaxType(e.target.value as typeof taxType);
                      }}
                    >
                      <option value="auto">Automatic: {autoInter ? 'IGST (other state)' : 'CGST + SGST'}</option>
                      <option value="cgst_sgst">CGST + SGST</option>
                      <option value="igst">IGST</option>
                    </select>
                  </div>
                  {lines.some((l) => l.kind === 'goods') && data.warehouses.length > 1 && (
                    <div>
                      <label className={labelCls} htmlFor="bill-wh">Warehouse</label>
                      <select
                        id="bill-wh"
                        className={field}
                        value={warehouseId || data.warehouses[0].id}
                        onChange={(e) => {
                          touch();
                          setWarehouseId(e.target.value);
                        }}
                      >
                        {data.warehouses.map((w) => (
                          <option key={w.id} value={w.id}>
                            {w.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
                <div>
                  <label className={labelCls} htmlFor="bill-notes">Notes</label>
                  <textarea
                    id="bill-notes"
                    rows={2}
                    maxLength={2000}
                    className={field}
                    value={notes}
                    onChange={(e) => {
                      touch();
                      setNotes(e.target.value);
                    }}
                  />
                </div>
              </div>

              <dl className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm tabular-nums dark:border-[#2A3042] dark:bg-[#141722]">
                <div className="flex justify-between"><dt>Amount before GST</dt><dd>{inr(totals.subtotal)}</dd></div>
                {interState ? (
                  <div className="flex justify-between"><dt>IGST</dt><dd>{inr(totals.igst)}</dd></div>
                ) : (
                  <>
                    <div className="flex justify-between"><dt>CGST</dt><dd>{inr(totals.cgst)}</dd></div>
                    <div className="flex justify-between"><dt>SGST</dt><dd>{inr(totals.sgst)}</dd></div>
                  </>
                )}
                <div className="flex items-center justify-between gap-3">
                  <dt><label htmlFor="bill-other">Other charges (no GST)</label></dt>
                  <dd>
                    <input id="bill-other" type="number" min={0} step="any" className={`${field} w-28 text-right`} value={otherCharges} onChange={(e) => { touch(); setOtherCharges(e.target.value); }} />
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <dt className="flex items-center gap-2">
                    <label htmlFor="bill-round">Round-off</label>
                    <button type="button" onClick={() => { touch(); setRoundOff(String(round2(Math.round(totals.beforeRoundOff) - totals.beforeRoundOff))); }} className="text-xs font-semibold text-crm-blue hover:underline">
                      To nearest ₹
                    </button>
                  </dt>
                  <dd>
                    <input id="bill-round" type="number" step="any" className={`${field} w-28 text-right`} value={roundOff} onChange={(e) => { touch(); setRoundOff(e.target.value); }} />
                  </dd>
                </div>
                <div className="flex justify-between border-t border-slate-300 pt-2 text-base font-bold dark:border-[#2A3042]"><dt>Total</dt><dd>{inr(totals.total)}</dd></div>
                <div className="flex items-center justify-between gap-3">
                  <dt><label htmlFor="bill-printed">Total printed on the bill (to check)</label></dt>
                  <dd>
                    <input id="bill-printed" type="number" min={0} step="any" className={`${field} w-28 text-right`} value={printedTotal} onChange={(e) => setPrintedTotal(e.target.value)} />
                  </dd>
                </div>
                {mismatch && (
                  <p className="flex items-start gap-1.5 text-amber-800 dark:text-amber-300">
                    <AlertTriangle size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
                    Differs by {inr(Math.abs(round2(num(printedTotal) - totals.total)))}. Check the rates, GST and round-off.
                  </p>
                )}
              </dl>
            </div>
          </div>
        )}

        <footer className="sticky bottom-0 rounded-b-2xl border-t border-slate-200 bg-white px-4 py-3 dark:border-[#2A3042] dark:bg-[#181B26] sm:px-6">
          {error && (
            <p role="alert" className="mb-2 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-500/40 dark:bg-red-500/10 dark:text-red-200">
              {error}
            </p>
          )}
          {confirmClose ? (
            <div className="flex flex-wrap items-center justify-end gap-2 text-sm">
              <span className="mr-auto font-semibold">Close without saving?</span>
              <button type="button" onClick={() => setConfirmClose(false)} className="rounded-lg border border-slate-300 px-4 py-2 font-semibold dark:border-[#2A3042]">
                Keep editing
              </button>
              <button type="button" onClick={onClose} className="rounded-lg bg-red-600 px-4 py-2 font-bold text-white hover:bg-red-500">
                Discard
              </button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-end gap-2 text-sm">
              <button type="button" onClick={requestClose} disabled={Boolean(saving)} className="rounded-lg border border-slate-300 px-4 py-2 font-semibold hover:bg-slate-100 dark:border-[#2A3042] dark:hover:bg-white/5">
                Cancel
              </button>
              {!isPosted && (
                <button type="button" onClick={() => void save('draft')} disabled={Boolean(saving) || uploading || !data} className="rounded-lg border border-slate-300 px-4 py-2 font-semibold hover:bg-slate-100 disabled:opacity-50 dark:border-[#2A3042] dark:hover:bg-white/5">
                  {saving === 'draft' ? 'Saving...' : 'Save as draft'}
                </button>
              )}
              <button type="button" onClick={() => void save('posted')} disabled={Boolean(saving) || uploading || !data} className="btn-primary px-5 py-2 font-bold disabled:opacity-50">
                {saving === 'posted' ? 'Saving...' : isPosted ? 'Save changes' : 'Save bill'}
              </button>
            </div>
          )}
        </footer>
      </div>
    </div>
  );
}
