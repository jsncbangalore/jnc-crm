/** The Movements, Transfers and Buying list tabs of the Inventory page. */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Download, FileText, Share2, Trash2 } from 'lucide-react';
import CreateDocumentModal, { DocumentPrefill } from '../invoices/CreateDocumentModal';
import { inventoryApi } from '../../services/api';
import { inr, todayLocal } from '../../utils/billTotals';
import { encodeCartForUrl } from '../../utils/cartShare';
import { askConfirm } from '../common/ConfirmDialog';
import { documentLink } from './ItemDetailPanel';
import {
  Empty, ErrorNote, Loading, Pager, Warehouse, control, countOf, dayOf, mainBtn, num, plainBtn, serverMessage, tableBox, tbodyCls, theadCls, timeOf,
} from './inventoryUi';

type Get = (k: string) => string;
type Set = (patch: Record<string, string>) => void;

const changeCls = (n: number) => `font-bold tabular-nums ${n < 0 ? 'text-red-600 dark:text-red-400' : 'text-emerald-700 dark:text-emerald-400'}`;
const signed = (n: number) => `${n > 0 ? '+' : ''}${num(n)}`;
const card = 'rounded-xl border border-slate-200 bg-white p-3 text-sm dark:border-[#2A3042] dark:bg-[#181B26]';
const muted = 'text-xs text-slate-600 dark:text-slate-400';

// ─── Movements ───────────────────────────────────────────────────────────────

export function MovementsTab({ get, set, warehouses, version, onOpen }: { get: Get; set: Set; warehouses: Warehouse[]; version: number; onOpen: (id: string) => void }) {
  const [data, setData] = useState<any | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const search = get('search');
  const kind = get('kind');
  const warehouse = get('warehouse');
  const from = get('from');
  const to = get('to');

  useEffect(() => setPage(1), [search, kind, warehouse, from, to]);

  useEffect(() => {
    let live = true;
    const t = setTimeout(() => {
      inventoryApi
        .getHistory({ search, kind, warehouse, from, to, page })
        .then((r) => {
          if (!live) return;
          setData(r.data);
          setError(null);
        })
        .catch((err) => live && setError(serverMessage(err, 'The movements could not be loaded.')));
    }, 200);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [search, kind, warehouse, from, to, page, version]);

  const filtersOn = Boolean(search || kind || warehouse || from || to);

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 items-end gap-2 sm:flex sm:flex-wrap">
        <input aria-label="Search movements" placeholder="Item name or code" value={search} onChange={(e) => set({ search: e.target.value })} className={`${control} col-span-2 min-w-[200px] flex-1`} />
        <select aria-label="Kind" value={kind} onChange={(e) => set({ kind: e.target.value })} className={control}>
          <option value="">In and out</option>
          <option value="in">In</option>
          <option value="out">Out</option>
          <option value="transfer">Transfers</option>
          <option value="adjustment">Corrections</option>
        </select>
        {warehouses.length > 1 && (
          <select aria-label="Warehouse" value={warehouse} onChange={(e) => set({ warehouse: e.target.value })} className={control}>
            <option value="">All warehouses</option>
            {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
          </select>
        )}
        <label className={muted}>From<input type="date" value={from} max={to || undefined} onChange={(e) => set({ from: e.target.value })} className={`${control} block w-full`} /></label>
        <label className={muted}>To<input type="date" value={to} min={from || undefined} onChange={(e) => set({ to: e.target.value })} className={`${control} block w-full`} /></label>
        {filtersOn && <button type="button" onClick={() => set({ search: '', kind: '', warehouse: '', from: '', to: '' })} className="px-2 py-2 text-sm font-semibold text-crm-blue hover:underline">Clear</button>}
      </div>
      <ErrorNote>{error}</ErrorNote>
      {!data ? (
        !error && <Loading label="Loading movements..." />
      ) : !data.items.length ? (
        <Empty title={filtersOn ? 'No movements match' : 'No movements yet'} text={filtersOn ? 'Change or clear the filters.' : 'Every stock change is listed here.'} />
      ) : (
        <>
          <ul className="space-y-2 md:hidden">
            {data.items.map((m: any) => (
              <li key={m.id} className={card}>
                <div className="flex justify-between gap-3">
                  <button type="button" onClick={() => onOpen(m.sku.id)} className="min-w-0 text-left font-bold hover:text-crm-blue">{m.sku.name}</button>
                  <span className={`whitespace-nowrap ${changeCls(m.change)}`}>{signed(m.change)} {m.sku.unit || 'Nos'}</span>
                </div>
                <p>{m.reason || 'Stock changed'}{m.document && <> · <Link to={documentLink(m.document)} className="font-semibold text-crm-blue">{m.document.label}</Link></>}</p>
                <p className={muted}>{[timeOf(m.at), m.by, m.warehouse, m.project].filter(Boolean).join(' · ')}</p>
              </li>
            ))}
          </ul>
          <div className={`hidden md:block ${tableBox}`}>
            <table className="w-full text-sm">
              <thead className={theadCls}>
                <tr>{['Date', 'Item', 'What happened', 'Warehouse', 'Project', 'By'].map((h) => <th key={h} className="px-3 py-2.5">{h}</th>)}<th className="px-3 py-2.5 text-right">Change</th><th className="px-3 py-2.5 text-right">Left</th></tr>
              </thead>
              <tbody className={tbodyCls}>
                {data.items.map((m: any) => (
                  <tr key={m.id}>
                    <td className="whitespace-nowrap px-3 py-2.5">{timeOf(m.at)}</td>
                    <td className="max-w-[260px] px-3 py-2.5"><button type="button" onClick={() => onOpen(m.sku.id)} className="text-left font-semibold hover:text-crm-blue hover:underline">{m.sku.name}</button><span className={`block ${muted}`}>{m.sku.skuCode}</span></td>
                    <td className="max-w-[260px] px-3 py-2.5">{m.reason || 'Stock changed'}{m.document && <> · <Link to={documentLink(m.document)} className="font-semibold text-crm-blue hover:underline">{m.document.label}</Link></>}{m.note && <span className={`block ${muted}`}>{m.note}</span>}</td>
                    <td className="px-3 py-2.5">{m.warehouse || '-'}</td>
                    <td className="px-3 py-2.5">{m.project || '-'}</td>
                    <td className="px-3 py-2.5">{m.by || '-'}</td>
                    <td className={`whitespace-nowrap px-3 py-2.5 text-right ${changeCls(m.change)}`}>{signed(m.change)}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{m.balance === null ? '-' : num(m.balance)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-slate-600 dark:text-slate-400">
            <span>{countOf(data.total, 'movement')}</span>
            <Pager page={data.page} pages={data.pages} onPage={setPage} />
          </div>
        </>
      )}
    </div>
  );
}

// ─── Transfers ───────────────────────────────────────────────────────────────

const TRANSFER_LABEL: Record<string, string> = { in_transit: 'On the way', completed: 'Received', cancelled: 'Cancelled' };

export function TransfersTab({ warehouses, canManage, version, onChanged, onOpen, onAddWarehouse }: { warehouses: Warehouse[]; canManage: boolean; version: number; onChanged: (message: string) => void; onOpen: (id: string) => void; onAddWarehouse: () => void }) {
  const [data, setData] = useState<any | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState('');

  useEffect(() => {
    let live = true;
    inventoryApi
      .getTransfers({ page })
      .then((r) => live && setData(r.data))
      .catch((err) => live && setError(serverMessage(err, 'The transfers could not be loaded.')));
    return () => {
      live = false;
    };
  }, [page, version]);

  const run = async (t: any, how: 'receiveTransfer' | 'cancelTransfer') => {
    if (
      how === 'cancelTransfer' &&
      !(await askConfirm({ title: 'Cancel this transfer?', text: `${num(t.quantity)} ${t.sku.unit || 'Nos'} go back to ${t.sourceWarehouse.name}.`, yes: 'Cancel transfer', no: 'Keep it', danger: true }))
    )
      return;
    setBusy(t.id);
    setError(null);
    try {
      await inventoryApi[how](t.id);
      onChanged(how === 'receiveTransfer' ? `${t.sku.name} received in ${t.destinationWarehouse.name}.` : 'Transfer cancelled.');
    } catch (err) {
      setError(serverMessage(err, 'The transfer could not be changed.'));
    } finally {
      setBusy('');
    }
  };

  if (!data) return error ? <ErrorNote>{error}</ErrorNote> : <Loading label="Loading transfers..." />;
  return (
    <div className="space-y-3">
      <ErrorNote>{error}</ErrorNote>
      {!data.items.length ? (
        <Empty
          title="No transfers yet"
          text={warehouses.length > 1 ? 'Open an item and choose "Stock in / out", then "Move".' : 'You have one warehouse. Add another to move goods between them.'}
        >
          {warehouses.length < 2 && canManage && <button type="button" onClick={onAddWarehouse} className={mainBtn}>Add warehouse</button>}
        </Empty>
      ) : (
        <>
          <ul className="space-y-2">
            {data.items.map((t: any) => (
              <li key={t.id} className={`${card} flex flex-wrap items-center justify-between gap-3`}>
                <div className="min-w-0">
                  <button type="button" onClick={() => onOpen(t.skuId)} className="text-left font-bold hover:text-crm-blue hover:underline">{num(t.quantity)} {t.sku.unit || 'Nos'} · {t.sku.name}</button>
                  <p>{t.sourceWarehouse.name} → {t.destinationWarehouse.name}</p>
                  <p className={muted}>{[t.transferNumber, dayOf(t.createdAt), t.initiatedBy?.name, t.notes].filter(Boolean).join(' · ')}</p>
                </div>
                <div className="flex items-center gap-2">
                  <span className={`text-sm font-semibold ${t.status === 'in_transit' ? 'text-amber-700 dark:text-amber-300' : 'text-slate-600 dark:text-slate-400'}`}>{TRANSFER_LABEL[t.status] || t.status}</span>
                  {t.status === 'in_transit' && canManage && (
                    <>
                      <button type="button" disabled={busy === t.id} onClick={() => void run(t, 'receiveTransfer')} className={mainBtn}>Received</button>
                      <button type="button" disabled={busy === t.id} onClick={() => void run(t, 'cancelTransfer')} className={plainBtn}>Cancel</button>
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>
          <div className="flex justify-end text-sm"><Pager page={data.page} pages={data.totalPages} onPage={setPage} /></div>
        </>
      )}
    </div>
  );
}

// ─── Buying list ─────────────────────────────────────────────────────────────

export interface BuyLine {
  id: string;
  skuId: string;
  skuCode: string;
  name: string;
  hsnCode: string | null;
  unit: string;
  category?: string;
  packageType?: string | null;
  project: string;
  quantity: number;
  onHand: number;
  costPrice: number | null;
  taxRate: number;
  supplier: { id: string; name: string; email?: string | null; phone?: string | null; gstin?: string | null; address?: string | null; city?: string | null; state?: string | null } | null;
  addedBy: string | null;
  addedAt: string;
}

/** 'Unit' is the stored default, not a real package such as SMD-0805 or TO-220. */
const realPackage = (p?: string | null) => !!p && !/^(unit|units|nos|no|pcs|piece|pieces|-)$/i.test(p.trim());

const OLD_LIST = 'crm_inventory_buy_list';

/** The list used to live in this browser only: move it to the shared list once. */
export async function moveOldBuyList(items: { id: string; skuCode: string }[]) {
  try {
    const old = JSON.parse(localStorage.getItem(OLD_LIST) || '[]');
    if (!Array.isArray(old) || !old.length) return false;
    const byCode = new Map(items.map((i) => [i.skuCode.toLowerCase(), i.id]));
    const lines = old
      .map((o: any) => ({ skuId: byCode.get(String(o.skuCode || '').toLowerCase()) || '', project: String(o.project || '').slice(0, 120), quantity: Number(o.quantityToBuy) || 0 }))
      .filter((l: any) => l.skuId && l.quantity > 0);
    if (lines.length) await inventoryApi.addToBuyList(lines);
    localStorage.removeItem(OLD_LIST);
    return lines.length > 0;
  } catch {
    return false; // stays in the browser, tried again next time
  }
}

export function BuyListTab({ lines, error, canManage, canSeeCost, onReload, onOpen, onBill, onAddLow, lowCount }: {
  lines: BuyLine[] | null;
  error: string | null;
  canManage: boolean;
  canSeeCost: boolean;
  onReload: () => Promise<void>;
  onOpen: (id: string) => void;
  onBill: (line: BuyLine) => void;
  onAddLow: () => void;
  lowCount: number;
}) {
  const [poFor, setPoFor] = useState<BuyLine[] | null>(null);
  const [poNote, setPoNote] = useState<string | null>(null);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const run = useCallback(
    async (call: () => Promise<unknown>) => {
      setProblem(null);
      try {
        await call();
      } catch (err) {
        setProblem(serverMessage(err, 'The buying list could not be changed.'));
      }
      await onReload();
    },
    [onReload],
  );

  const groups = useMemo(() => {
    const map = new Map<string, BuyLine[]>();
    for (const l of lines || []) {
      const name = l.supplier?.name || 'No supplier set';
      map.set(name, [...(map.get(name) || []), l]);
    }
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [lines]);

  if (!lines) return error ? <ErrorNote>{error}</ErrorNote> : <Loading label="Loading the buying list..." />;
  if (!lines.length) {
    return (
      <div className="space-y-4">
        {poNote && <p role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-900 dark:bg-emerald-500/10 dark:text-emerald-200">{poNote}</p>}
        <Empty title="Nothing to buy" text="Everyone in your company sees this list.">
          {canManage && lowCount > 0 && <button type="button" onClick={onAddLow} className={mainBtn}>Add {countOf(lowCount, 'low item')}</button>}
        </Empty>
      </div>
    );
  }

  const beforeGst = (l: BuyLine) => l.quantity * (l.costPrice || 0);
  const gst = (l: BuyLine) => (beforeGst(l) * l.taxRate) / 100;
  const total = lines.reduce((s, l) => s + beforeGst(l) + gst(l), 0);

  const excel = async () => {
    const XLSX = await import('xlsx');
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      book,
      XLSX.utils.json_to_sheet(
        groups.flatMap(([supplier, list]) =>
          list.map((l) => ({
            Supplier: supplier, 'Item code': l.skuCode, Item: l.name, Category: l.category || '', Package: l.packageType || '', HSN: l.hsnCode || '', Project: l.project, 'In stock': l.onHand, Quantity: l.quantity, Unit: l.unit,
            ...(canSeeCost ? { 'Buying price': l.costPrice || 0, 'GST %': l.taxRate, 'Total with GST': Math.round((beforeGst(l) + gst(l)) * 100) / 100 } : {}),
          })),
        ),
      ),
      'Buying list',
    );
    XLSX.writeFile(book, `buying-list-${todayLocal()}.xlsx`);
  };

  const share = async () => {
    const data = encodeCartForUrl(
      lines.map((l) => ({
        id: l.id, skuCode: l.skuCode, name: l.name, project: l.project, supplier: l.supplier?.name || '', currentStock: l.onHand,
        quantityToBuy: l.quantity, unit: l.unit, unitPrice: l.costPrice || 0, taxRate: l.taxRate,
      })),
    );
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/shared-cart?data=${data}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 3000);
    } catch {
      setProblem('The link could not be copied. Allow clipboard access and try again.');
    }
  };

  const clearAll = async () => {
    if (await askConfirm({ title: 'Clear the whole buying list?', text: 'It is cleared for everyone in your company.', yes: 'Clear list', danger: true })) await run(() => inventoryApi.clearBuyList());
  };

  const saveQuantity = (l: BuyLine) => {
    const text = draft[l.id];
    setDraft(({ [l.id]: _done, ...rest }) => rest);
    const n = Number(text);
    if (text === undefined || n === l.quantity) return;
    if (!(n > 0)) return setProblem('The quantity must be more than zero. Use the bin to remove a line.');
    void run(() => inventoryApi.setBuyQuantity(l.id, n));
  };

  // a purchase order for one supplier: the document form, filled from the list; saved, its lines leave the list
  const prefill = (list: BuyLine[]): DocumentPrefill => {
    const s = list[0]?.supplier;
    return {
      docType: 'purchase_order', stockDone: true, deliverySchedule: 'Within 7 days of this order',
      customerName: s?.name || '', customerPhone: s?.phone || '', customerEmail: s?.email || '', customerGstin: s?.gstin || '',
      ...(s?.state ? { customerState: s.state } : {}),
      billingAddress: [s?.address, s?.city, s?.state].filter(Boolean).join(', '),
      notes: `Made from the buying list on ${new Date().toLocaleDateString('en-IN')}.`,
      lines: list.map((l) => ({ skuId: l.skuId, description: [l.name, realPackage(l.packageType) && !l.name.includes(l.packageType!) ? l.packageType : ''].filter(Boolean).join(' '), hsnCode: l.hsnCode, unit: l.unit, quantity: l.quantity, unitPrice: l.costPrice || 0, taxRate: l.taxRate })),
    };
  };
  const madePo = async (doc: any, savedSkuIds?: string[]) => {
    // Only the items still on the saved order leave the list: a line taken out of the form stays to buy.
    const onOrder = new Set(savedSkuIds || []);
    const list = (poFor || []).filter((l) => onOrder.has(l.skuId));
    setPoFor(null);
    for (const l of list) await inventoryApi.removeFromBuyList(l.id).catch(() => undefined);
    setProblem(null);
    setPoNote(`Purchase order ${doc?.invoiceNumber || ''} saved. ${list.length ? `Its ${countOf(list.length, 'item')} left the buying list.` : 'The buying list did not change.'} Open it in Invoices to download the PDF, email it or send it on WhatsApp.`);
    onReload();
  };

  return (
    <div className="space-y-4">
      {poNote && <p role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-900 dark:bg-emerald-500/10 dark:text-emerald-200">{poNote}</p>}
      {poFor && <CreateDocumentModal isOpen onClose={() => setPoFor(null)} onCreated={(d, ids) => void madePo(d, ids)} prefill={prefill(poFor)} />}
      <div className="flex flex-wrap items-center gap-2">
        <p className="mr-auto text-sm text-slate-700 dark:text-slate-300">{countOf(lines.length, 'item')}{canSeeCost && <>, about <b>{inr(total)}</b> with GST</>}</p>
        {canManage && lowCount > 0 && <button type="button" onClick={onAddLow} className={plainBtn}>Add low items</button>}
        <button type="button" onClick={() => void excel()} className={plainBtn}><Download size={15} aria-hidden="true" /> Excel</button>
        <button type="button" onClick={() => void share()} title="Anyone with the link sees the list and its prices" className={plainBtn}>
          {copied ? <Check size={15} aria-hidden="true" /> : <Share2 size={15} aria-hidden="true" />} {copied ? 'Link copied' : 'Copy link'}
        </button>
        {canManage && (
          <button type="button" onClick={() => void clearAll()} className={plainBtn}>Clear list</button>
        )}
      </div>
      <ErrorNote>{problem || error}</ErrorNote>
      {groups.map(([supplier, list]) => (
        <section key={supplier}>
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <h3 className="mr-auto text-sm font-bold text-slate-900 dark:text-white">{supplier}</h3>
            {canManage && <button type="button" onClick={() => setPoFor(list)} className={plainBtn}><FileText size={15} aria-hidden="true" /> Make purchase order</button>}
          </div>
          <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white dark:divide-[#2A3042]/60 dark:border-[#2A3042] dark:bg-[#141722]">
            {list.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center gap-3 px-3 py-2.5 text-sm">
                <div className="min-w-[180px] flex-1">
                  <button type="button" onClick={() => onOpen(l.skuId)} className="text-left font-semibold hover:text-crm-blue hover:underline">{l.name}</button>
                  <p className={muted}>{[l.skuCode, l.project && `for ${l.project}`, `${num(l.onHand)} in stock`, l.addedBy && `added by ${l.addedBy}`].filter(Boolean).join(' · ')}</p>
                </div>
                <label className="flex items-center gap-2">
                  <span className="sr-only">Quantity of {l.name}</span>
                  <input
                    type="number" min={0} step="any" disabled={!canManage}
                    value={draft[l.id] ?? String(l.quantity)}
                    onChange={(e) => setDraft((d) => ({ ...d, [l.id]: e.target.value }))}
                    onBlur={() => saveQuantity(l)}
                    onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                    className={`${control} w-24 text-right`}
                  />
                  {l.unit}
                </label>
                {canSeeCost && <span className="w-28 text-right font-semibold tabular-nums">{inr(beforeGst(l) + gst(l))}</span>}
                {canManage && (
                  <span className="flex gap-1.5">
                    <button type="button" onClick={() => onBill(l)} className={plainBtn}>Bill arrived</button>
                    <button type="button" aria-label={`Remove ${l.name}`} onClick={() => void run(() => inventoryApi.removeFromBuyList(l.id))} className={plainBtn}><Trash2 size={15} /></button>
                  </span>
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

