/** Small pieces shared by the Inventory page, its side panel and its forms. */
import React from 'react';
import { ChevronDown, ChevronUp, Package, RefreshCw } from 'lucide-react';
import { serverMessage } from '../../utils/billTotals';
import { askConfirm } from '../common/ConfirmDialog';

export type ItemStatus = 'service' | 'out' | 'low' | 'ok';
export type StockAction = 'in' | 'out' | 'issue' | 'mark' | 'unmark' | 'count';

export interface StockRow {
  id: string;
  skuCode: string;
  name: string;
  description: string | null;
  category: string;
  unit: string;
  hsnCode: string | null;
  isService: boolean;
  taxRate: number;
  unitPrice: number;
  location?: string | null;
  datasheetUrl: string | null;
  costPrice: number | null;
  avgCost: number | null;
  value: number | null;
  reorderPoint: number;
  reorderQty: number;
  supplier: { id: string; name: string } | null;
  onHand: number;
  reserved: number;
  available: number;
  inTransit: number;
  status: ItemStatus;
  toBuy: number;
  idle: boolean;
  lastMovedAt: string | null;
  warehouses: { id: string; name: string; onHand: number; reserved: number }[];
  projects: { project: string; held: number; needed: number; used: number; short: number }[];
  toCheck: boolean;
  photo: string | null;
}

export interface Warehouse {
  id: string;
  name: string;
  code: string;
  city: string | null;
  address: string | null;
}

export interface InventoryLists {
  categories: string[];
  projects: string[];
  suppliers: { id: string; name: string }[];
  warehouses: Warehouse[];
}

export const control =
  'rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-crm-blue focus:outline-none disabled:opacity-60 dark:border-[#2A3042] dark:bg-[#141722] dark:text-white';
export const plainBtn =
  'inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-50 dark:border-[#2A3042] dark:bg-[#181B26] dark:text-slate-200 dark:hover:bg-white/5';
export const mainBtn = 'btn-primary inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-bold disabled:opacity-50';
export const tableBox = 'overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-[#2A3042] dark:bg-[#141722]';
export const theadCls = 'border-b border-slate-200 bg-slate-50 text-left text-xs text-slate-700 dark:border-[#2A3042] dark:bg-[#181B26] dark:text-slate-300';
export const tbodyCls = 'divide-y divide-slate-100 text-slate-900 dark:divide-[#2A3042]/60 dark:text-slate-100';

export const num = (n: number) => Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 4 });
export const countOf = (n: number, word: string) => `${num(n)} ${word}${n === 1 ? '' : 's'}`;
export const dayOf = (d: string | null | undefined) => (d ? new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '-');
export const timeOf = (d: string) => new Date(d).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });

export const STATUS_LABEL: Record<ItemStatus, string> = { ok: 'In stock', low: 'Low', out: 'Out of stock', service: 'Service' };
const STATUS_STYLE: Record<ItemStatus, string> = {
  ok: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300',
  low: 'bg-amber-100 text-amber-900 dark:bg-amber-500/15 dark:text-amber-300',
  out: 'bg-red-100 text-red-800 dark:bg-red-500/20 dark:text-red-300',
  service: 'bg-slate-200 text-slate-800 dark:bg-slate-500/20 dark:text-slate-200',
};

export const StatusBadge = ({ status }: { status: ItemStatus }) => (
  <span className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-bold ${STATUS_STYLE[status]}`}>{STATUS_LABEL[status]}</span>
);

export const Photo = ({ src, size = 36 }: { src: string | null; size?: number }) =>
  src ? (
    <img src={src} alt="" width={size} height={size} className="shrink-0 rounded-lg border border-slate-200 object-cover dark:border-[#2A3042]" style={{ width: size, height: size }} />
  ) : (
    <span
      aria-hidden="true"
      className="flex shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-400 dark:border-[#2A3042] dark:bg-[#181B26]"
      style={{ width: size, height: size }}
    >
      <Package size={size / 2.2} />
    </span>
  );

export const Field = ({ label, hint, children, wide }: { label: string; hint?: string; children: React.ReactNode; wide?: boolean }) => (
  <label className={`block text-sm font-semibold text-slate-800 dark:text-slate-200 ${wide ? 'sm:col-span-2' : ''}`}>
    {label}
    <span className="mt-1 block font-normal">{children}</span>
    {hint && <span className="mt-1 block text-xs font-normal text-slate-600 dark:text-slate-400">{hint}</span>}
  </label>
);

export const ErrorNote = ({ children }: { children?: React.ReactNode }) =>
  children ? (
    <p role="alert" className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-500/40 dark:bg-red-500/10 dark:text-red-200">
      {children}
    </p>
  ) : null;

export const Loading = ({ label }: { label: string }) => (
  <div className="py-16 text-center text-sm text-slate-500">
    <RefreshCw size={20} className="mx-auto mb-2 animate-spin text-crm-blue" aria-hidden="true" />
    {label}
  </div>
);

export const Empty = ({ title, text, children }: { title: string; text?: string; children?: React.ReactNode }) => (
  <div className="rounded-xl border border-dashed border-slate-300 px-4 py-14 text-center dark:border-[#2A3042]">
    <Package size={28} className="mx-auto mb-2 text-slate-400" aria-hidden="true" />
    <p className="font-semibold text-slate-900 dark:text-white">{title}</p>
    {text && <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{text}</p>}
    {children && <div className="mt-4 flex flex-wrap justify-center gap-2">{children}</div>}
  </div>
);

export const Pager = ({ page, pages, onPage }: { page: number; pages: number; onPage: (p: number) => void }) =>
  pages > 1 ? (
    <span className="flex items-center gap-2">
      <button type="button" disabled={page <= 1} onClick={() => onPage(page - 1)} className={plainBtn}>Previous</button>
      Page {page} of {pages}
      <button type="button" disabled={page >= pages} onClick={() => onPage(page + 1)} className={plainBtn}>Next</button>
    </span>
  ) : null;

export const SortHead = ({ k, sort, dir, onSort, right, children }: { k: string; sort: string; dir: string; onSort: (k: string) => void; right?: boolean; children: React.ReactNode }) => (
  <th className={`whitespace-nowrap px-3 py-2.5 ${right ? 'text-right' : 'text-left'}`} aria-sort={sort === k ? (dir === 'desc' ? 'descending' : 'ascending') : 'none'}>
    <button type="button" onClick={() => onSort(k)} className="inline-flex items-center gap-1 font-bold hover:text-crm-blue">
      {children}
      {sort === k && (dir === 'desc' ? <ChevronDown size={13} aria-hidden="true" /> : <ChevronUp size={13} aria-hidden="true" />)}
    </button>
  </th>
);

export { serverMessage };

/**
 * Runs a call that takes stock. When the server says there is not enough and an administrator may go on,
 * it asks first and sends it again. Returns null when the person says no.
 */
export async function withStockConfirm<T>(call: (extra: { allowNegativeStock?: boolean }) => Promise<T>): Promise<T | null> {
  try {
    return await call({});
  } catch (err: any) {
    if (err?.response?.data?.code !== 'NOT_ENOUGH_STOCK_CONFIRM') throw err;
    const yes = await askConfirm({
      title: 'Not enough stock',
      text: `${serverMessage(err, 'There is not enough stock.')}\n\nIf you continue, the stock goes below zero.`,
      yes: 'Continue anyway',
      danger: true,
    });
    if (!yes) return null;
    return call({ allowNegativeStock: true });
  }
}

/** Shrinks a picture to a small square-ish thumbnail that is kept with the item. */
export async function photoData(file: File, max = 320): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const scale = Math.min(1, max / Math.max(img.width, img.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    for (const q of [0.82, 0.6, 0.4]) {
      const data = canvas.toDataURL('image/jpeg', q);
      if (data.length < 110000) return data;
    }
    throw new Error('too large');
  } finally {
    URL.revokeObjectURL(url);
  }
}
