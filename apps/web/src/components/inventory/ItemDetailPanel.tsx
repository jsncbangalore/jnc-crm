/** Side panel for one item: where the stock is, every movement, who sold it to us and who bought it. */
import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeftRight, FolderPlus, Pencil, Plus, ShoppingCart, X } from 'lucide-react';
import { inventoryApi } from '../../services/api';
import { inr } from '../../utils/billTotals';
import { ErrorNote, Loading, Photo, StatusBadge, StockRow, dayOf, mainBtn, num, plainBtn, serverMessage, timeOf } from './inventoryUi';
import { StockButtons } from './SimpleStock';
import { BillFile } from './BillFile';
import { PROJECTS_ON } from '../../utils/business';
import { ActionKind } from './StockActionModal';

interface Props {
  itemId: string | null;
  /** Changes when stock changed, so the panel reads it again */
  version: number;
  canManage: boolean;
  canDelete: boolean;
  onClose: () => void;
  onAction: (item: StockRow, kind: ActionKind) => void;
  onNewBill: (item: StockRow) => void;
  onEdit: (item: StockRow) => void;
  onBuy: (item: StockRow) => void;
  onAddTo: (item: StockRow) => void;
  onDeleted: (message: string) => void;
  /** Names and numbers only */
  simple?: boolean;
}

export const documentLink = (d: { label: string; page: string }) => `/${d.page}?search=${encodeURIComponent(d.label)}`;

const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section>
    <h3 className="mb-2 text-sm font-bold">{title}</h3>
    {children}
  </section>
);
const none = 'text-sm text-slate-600 dark:text-slate-400';
const list = 'divide-y divide-slate-100 rounded-lg border border-slate-200 text-sm dark:divide-[#2A3042] dark:border-[#2A3042]';
const linkCls = 'font-semibold text-crm-blue hover:underline';

export function ItemDetailPanel({ itemId, version, canManage, canDelete, onClose, onAction, onNewBill, onEdit, onBuy, onAddTo, onDeleted, simple }: Props) {
  const [item, setItem] = useState<any | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [datasheet, setDatasheet] = useState(false);

  useEffect(() => {
    setItem(null);
    setDeleting(false);
    setBusy(false);
    setDatasheet(false);
  }, [itemId]);

  useEffect(() => {
    if (!itemId) return;
    setError(null);
    let live = true;
    inventoryApi
      .getItem(itemId)
      .then((res) => live && setItem(res.data))
      .catch((err) => live && setError(serverMessage(err, 'The item could not be opened.')));
    return () => {
      live = false;
    };
  }, [itemId, version]);

  useEffect(() => {
    if (!itemId) return;
    // A form on top of the panel handles Escape itself
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && document.querySelectorAll('[role="dialog"]').length === 1 && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [itemId, onClose]);

  if (!itemId) return null;

  const remove = async () => {
    setBusy(true);
    setError(null);
    try {
      await inventoryApi.deleteItem(item.id);
      onDeleted(`${item.name} deleted.`);
    } catch (err) {
      setError(serverMessage(err, 'The item could not be deleted.'));
      setBusy(false);
      setDeleting(false);
    }
  };

  const unit = item?.unit;
  const facts: [string, React.ReactNode][] = item
    ? [
        ...(item.isService
          ? []
          : ([
              ['In stock', `${num(item.onHand)} ${unit}`],
              ['Reserved for orders', num(item.reserved)],
              ['Available', num(item.available)],
              ...(item.inTransit ? [['On the way', num(item.inTransit)]] : []),
              ['Low stock level', num(item.reorderPoint)],
            ] as [string, string][])),
        ...(item.location ? ([['Kept at', item.location]] as [string, string][]) : []),
        ...(simple ? [] : ([
        ...(item.canSeeCost ? ([[item.isService ? 'Buying price' : 'Average cost', inr(item.avgCost)]] as [string, string][]) : []),
        ...(item.canSeeCost && !item.isService ? ([['Value', inr(item.value)]] as [string, string][]) : []),
        ['Selling price', inr(item.unitPrice)],
        ['GST', `${item.taxRate}%`],
        [item.isService ? 'SAC' : 'HSN', item.hsnCode || 'Not set'],
        ['Usual supplier', item.supplier?.name || 'Not set'],
        ] as [string, React.ReactNode][])),
      ]
    : [];

  return (
    <div className="fixed inset-0 z-40 !m-0 flex justify-end bg-black/60" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside role="dialog" aria-modal="true" aria-label="Item details" className="flex h-full w-full max-w-2xl flex-col overflow-hidden bg-white text-slate-900 shadow-2xl dark:bg-[#181B26] dark:text-slate-100">
        <header className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-[#2A3042]">
          <div className="flex min-w-0 items-center gap-3">
            {item && <Photo src={item.photo} size={56} />}
            <div className="min-w-0">
              <h2 className="text-lg font-bold">{item?.name || 'Item'}</h2>
              {item && (
                <p className="flex flex-wrap items-center gap-2 text-sm text-slate-600 dark:text-slate-400">
                  {item.skuCode} · {item.category} <StatusBadge status={item.status} />
                </p>
              )}
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-white/5"><X size={18} /></button>
        </header>

        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          <ErrorNote>{error}</ErrorNote>
          {!item && !error && <Loading label="Opening the item..." />}
          {item && (
            <>
              {canManage && (
                <div className="flex flex-wrap gap-2">
                  {simple && !item.isService && <StockButtons item={item} onAction={onAction} />}
                  {!simple && !item.isService && <button type="button" onClick={() => onAction(item, 'in')} className={mainBtn}><ArrowLeftRight size={14} aria-hidden="true" /> Stock in / out</button>}
                  {!simple && <button type="button" onClick={() => onNewBill(item)} className={plainBtn}><Plus size={14} aria-hidden="true" /> New bill</button>}
                  {!item.isService && <button type="button" onClick={() => onBuy(item)} className={plainBtn}><ShoppingCart size={14} aria-hidden="true" /> Add to buying list</button>}
                  <button type="button" onClick={() => onAddTo(item)} className={plainBtn}><FolderPlus size={14} aria-hidden="true" /> {PROJECTS_ON ? 'Add to project or product' : 'Add to product'}</button>
                  <button type="button" onClick={() => onEdit(item)} className={plainBtn}><Pencil size={14} aria-hidden="true" /> Edit</button>
                </div>
              )}

              <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
                {facts.map(([k, v]) => (
                  <div key={k}>
                    <dt className="text-xs text-slate-600 dark:text-slate-400">{k}</dt>
                    <dd className="font-semibold tabular-nums">{v}</dd>
                  </div>
                ))}
              </dl>
              {item.description && <p className="whitespace-pre-wrap text-sm">{item.description}</p>}

              {item.datasheetUrl && (
                <div>
                  <button type="button" aria-expanded={datasheet} onClick={() => setDatasheet((v) => !v)} className={plainBtn}>{datasheet ? 'Hide datasheet' : 'Open datasheet'}</button>
                  {datasheet && <div className="mt-3"><BillFile url={item.datasheetUrl} label={`Datasheet of ${item.name}`} /></div>}
                </div>
              )}

              {!item.isService && (
                <div className="grid gap-5 sm:grid-cols-2">
                  <Section title="Warehouses">
                    {item.warehouses.length ? (
                      <ul className={list}>
                        {item.warehouses.map((w: any) => (
                          <li key={w.id} className="flex justify-between gap-3 px-3 py-2"><span>{w.name}</span><span className="font-semibold tabular-nums">{num(w.onHand)} {unit}</span></li>
                        ))}
                      </ul>
                    ) : <p className={none}>No stock yet.</p>}
                  </Section>
                  {(PROJECTS_ON || item.projects.length > 0) && <Section title="Projects">
                    {item.projects.length ? (
                      <ul className={list}>
                        {item.projects.map((p: any) => (
                          <li key={p.project} className="flex justify-between gap-3 px-3 py-2">
                            <span className="min-w-0 break-words">{p.project}</span>
                            <span className="whitespace-nowrap text-right tabular-nums">
                              {p.needed > 0 && <span className="block">Needs <b>{num(p.needed)}</b></span>}
                              <span className="block text-xs text-slate-600 dark:text-slate-400">{num(p.held)} set aside{p.used > 0 && `, ${num(p.used)} used`}</span>
                            </span>
                          </li>
                        ))}
                      </ul>
                    ) : <p className={none}>Not in a project.</p>}
                  </Section>}
                </div>
              )}

              {(item.parts > 0 || item.partOf.length > 0) && (
                <Section title="Products">
                  <ul className={list}>
                    {item.parts > 0 && (
                      <li className="flex justify-between gap-3 px-3 py-2">
                        <span>Made from {item.parts === 1 ? '1 part' : `${num(item.parts)} parts`}</span>
                        <Link to={`/inventory?tab=products`} onClick={onClose} className={linkCls}>Open products</Link>
                      </li>
                    )}
                    {item.partOf.map((p: any) => (
                      <li key={p.id} className="flex justify-between gap-3 px-3 py-2"><span className="min-w-0 break-words">Part of {p.name}</span><span className="whitespace-nowrap font-semibold tabular-nums">{num(p.quantity)} {unit}</span></li>
                    ))}
                  </ul>
                </Section>
              )}

              {item.reservedFor.length > 0 && (
                <Section title="Reserved for orders">
                  <ul className={list}>
                    {item.reservedFor.map((o: any) => (
                      <li key={o.id} className="flex justify-between gap-3 px-3 py-2">
                        <span><Link to={documentLink({ label: o.orderNumber, page: 'orders' })} className={linkCls}>{o.orderNumber}</Link> · {o.customerName}</span>
                        <span className="font-semibold tabular-nums">{num(o.quantity)} {unit}</span>
                      </li>
                    ))}
                  </ul>
                </Section>
              )}

              {!item.isService && (
                <Section title="Stock movements">
                  {item.movements.length ? (
                    <ul className={list}>
                      {item.movements.map((m: any) => (
                        <li key={m.id} className="flex justify-between gap-3 px-3 py-2">
                          <span className="min-w-0">
                            <span className="font-semibold">{m.reason || 'Stock changed'}</span>
                            {m.document && <> · <Link to={documentLink(m.document)} className={linkCls}>{m.document.label}</Link></>}
                            <span className="block text-xs text-slate-600 dark:text-slate-400">
                              {[timeOf(m.at), m.by, m.warehouse, m.project, m.note].filter(Boolean).join(' · ')}
                            </span>
                          </span>
                          <span className="whitespace-nowrap text-right tabular-nums">
                            <span className={`font-bold ${m.change < 0 ? 'text-red-600 dark:text-red-400' : 'text-emerald-700 dark:text-emerald-400'}`}>{m.change > 0 ? '+' : ''}{num(m.change)}</span>
                            {m.balance !== null && <span className="block text-xs text-slate-600 dark:text-slate-400">{num(m.balance)} left</span>}
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : <p className={none}>No movements yet.</p>}
                  {item.movements.length >= 30 && (
                    <Link to={`/inventory?tab=movements&search=${encodeURIComponent(item.skuCode)}`} onClick={onClose} className={`mt-2 inline-block text-sm ${linkCls}`}>All movements</Link>
                  )}
                </Section>
              )}

              {item.canSeeCost && !simple && (
                <Section title="Bought from">
                  {item.purchases.length ? (
                    <ul className={list}>
                      {item.purchases.map((p: any, n: number) => (
                        <li key={n} className="flex justify-between gap-3 px-3 py-2">
                          <span>{p.supplier}<span className="block text-xs text-slate-600 dark:text-slate-400">{dayOf(p.date)} · <Link to={documentLink({ label: p.billNumber, page: 'bills' })} className={linkCls}>{p.billNumber}</Link></span></span>
                          <span className="whitespace-nowrap text-right tabular-nums"><span className="font-semibold">{inr(p.unitPrice)}</span><span className="block text-xs text-slate-600 dark:text-slate-400">{num(p.quantity)} {unit}</span></span>
                        </li>
                      ))}
                    </ul>
                  ) : <p className={none}>No bills with this item yet.</p>}
                </Section>
              )}

              <Section title="Sold to">
                {item.sales.length ? (
                  <ul className={list}>
                    {item.sales.map((s: any, n: number) => (
                      <li key={n} className="flex justify-between gap-3 px-3 py-2">
                        <span>{s.customer}<span className="block text-xs text-slate-600 dark:text-slate-400">{dayOf(s.date)} · <Link to={documentLink({ label: s.invoiceNumber, page: 'invoices' })} className={linkCls}>{s.invoiceNumber}</Link></span></span>
                        <span className="whitespace-nowrap text-right tabular-nums"><span className="font-semibold">{inr(s.unitPrice)}</span><span className="block text-xs text-slate-600 dark:text-slate-400">{num(s.quantity)} {unit}</span></span>
                      </li>
                    ))}
                  </ul>
                ) : <p className={none}>Not on any invoice yet.</p>}
              </Section>

              {canDelete &&
                (deleting ? (
                  <div className="rounded-xl border border-red-300 bg-red-50 p-4 text-sm text-red-900 dark:border-red-500/40 dark:bg-red-500/10 dark:text-red-100">
                    <p className="font-bold">Delete {item.name}?</p>
                    <p className="mt-1">It leaves the inventory{item.onHand > 0 ? ` with its ${num(item.onHand)} ${unit} in stock` : ''}. Old bills, orders and invoices keep it.</p>
                    <div className="mt-3 flex gap-2">
                      <button type="button" disabled={busy} onClick={() => setDeleting(false)} className={plainBtn}>Keep it</button>
                      <button type="button" disabled={busy} onClick={() => void remove()} className="rounded-lg bg-red-600 px-4 py-2 font-bold text-white hover:bg-red-500 disabled:opacity-50">{busy ? 'Deleting...' : 'Delete item'}</button>
                    </div>
                  </div>
                ) : (
                  <button type="button" onClick={() => setDeleting(true)} className="text-sm font-semibold text-red-600 hover:underline dark:text-red-400">Delete item</button>
                ))}
            </>
          )}
        </div>
      </aside>
    </div>
  );
}
