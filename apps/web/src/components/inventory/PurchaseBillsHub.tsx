/** Bills list: what is owed and when, with filters, a side panel per bill, and Excel export. */
import { useCreated } from '../../contexts/QuickCreateContext';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AlertTriangle, ArrowDown, ArrowUp, Download, Paperclip, Plus, Receipt, RefreshCw, Search, Truck, X } from 'lucide-react';
import { inventoryApi } from '../../services/api';
import { BILL_STATE_LABEL, BillState, billDay, billState, dueDay, inr, serverMessage, todayLocal } from '../../utils/billTotals';
import { ErrorStateCard } from '../common/ErrorStateCard';
import UnifiedRecordPaymentModal from '../common/UnifiedRecordPaymentModal';
import { BillDetailPanel } from './BillDetailPanel';
import { BillFormModal } from './BillFormModal';
import { CourierBillModal } from './CourierBillModal';
import { DigitalSoftCopyModal } from './DigitalSoftCopyModal';

const PAGE_SIZE = 25;

const TABS = [
  ['all', 'All'],
  ['draft', 'Draft'],
  ['topay', 'To pay'],
  ['overdue', 'Overdue'],
  ['paid', 'Paid'],
  ['courier', 'Courier'],
  ['cancelled', 'Cancelled'],
] as const;

const STATE_STYLE: Record<BillState, string> = {
  draft: 'bg-slate-200 text-slate-800 dark:bg-slate-500/20 dark:text-slate-200',
  cancelled: 'bg-slate-200 text-slate-600 line-through dark:bg-slate-500/20 dark:text-slate-400',
  paid: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300',
  overdue: 'bg-red-100 text-red-800 dark:bg-red-500/20 dark:text-red-300',
  partial: 'bg-amber-100 text-amber-900 dark:bg-amber-500/15 dark:text-amber-300',
  unpaid: 'bg-blue-100 text-blue-800 dark:bg-blue-500/20 dark:text-blue-300',
};

type Row = { b: any; state: BillState; day: string; due: string | null };
type SortKey = 'day' | 'number' | 'supplier' | 'due' | 'total' | 'balance';

const SORT: Record<SortKey, (r: Row) => string | number> = {
  day: (r) => r.day,
  number: (r) => String(r.b.invoiceNumber || '').toLowerCase(),
  supplier: (r) => String(r.b.vendorName || '').toLowerCase(),
  due: (r) => r.due || '9999',
  total: (r) => Number(r.b.grandTotal) || 0,
  balance: (r) => r.b.balance || 0,
};

const control =
  'rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-crm-blue focus:outline-none dark:border-[#2A3042] dark:bg-[#141722] dark:text-white';
const plainBtn =
  'inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-100 dark:border-[#2A3042] dark:bg-[#181B26] dark:text-slate-200 dark:hover:bg-white/5';

const countOf = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

const plusDays = (day: string, n: number) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

const StateBadge = ({ r }: { r: Row }) => (
  <span className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-bold ${STATE_STYLE[r.state]}`}>
    {BILL_STATE_LABEL[r.state]}
  </span>
);

export const PurchaseBillsHub: React.FC = () => {
  const [params, setParams] = useSearchParams();
  const [bills, setBills] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ status?: number; message: string; isNetworkError: boolean } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'day', dir: -1 });

  const [openId, setOpenId] = useState<string | null>(null);
  const [form, setForm] = useState<{ bill: any | null } | null>(null);
  const [payBill, setPayBill] = useState<any | null>(null);
  const [softCopy, setSoftCopy] = useState<any | null>(null);
  const [courier, setCourier] = useState(false);

  // Filters live in the address, so a filtered list can be bookmarked, shared and survives a refresh
  const get = (k: string) => params.get(k) || '';
  const set = useCallback(
    (patch: Record<string, string>) => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          for (const [k, v] of Object.entries(patch)) {
            if (v) next.set(k, v);
            else next.delete(k);
          }
          return next;
        },
        { replace: true },
      );
      setPage(1);
    },
    [setParams],
  );
  const tab = get('tab') || 'all';
  const only = get('only'); // due7 | month | check | noscan | nogstin
  const search = get('search');
  const supplier = get('supplier');
  const project = get('project');
  const from = get('from');
  const to = get('to');

  const fetchBills = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await inventoryApi.getPurchaseBills({ includeCancelled: 1 });
      setBills(Array.isArray(res.data?.data) ? res.data.data : []);
    } catch (err: any) {
      setError({
        status: err.response?.status,
        message: serverMessage(err, 'The bills could not be loaded.'),
        isNetworkError: !err.response,
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchBills();
  }, [fetchBills]);

  useCreated(['bill'], () => void fetchBills());
  // "New bill" from the + menu or another page
  useEffect(() => {
    if (params.get('action') === 'create') setForm({ bill: null });
    if (params.has('action') || params.has('_t')) set({ action: '', _t: '' });
  }, [params, set]);

  const today = todayLocal();
  const week = plusDays(today, 7);
  const month = today.slice(0, 7);

  const rows: Row[] = useMemo(
    () => bills.map((b) => ({ b, state: billState(b, today), day: billDay(b), due: dueDay(b) })),
    [bills, today],
  );
  const posted = rows.filter((r) => r.state !== 'draft' && r.state !== 'cancelled');
  const owed = posted.filter((r) => r.b.balance > 0);
  const overdue = owed.filter((r) => r.state === 'overdue');
  const due7 = owed.filter((r) => r.due && r.due >= today && r.due <= week);
  const thisMonth = posted.filter((r) => r.day.slice(0, 7) === month);
  const toCheck = posted.filter((r) => r.b.needsPaymentCheck);
  const sumBalance = (list: Row[]) => list.reduce((s, r) => s + r.b.balance, 0);

  const inTab = (r: Row, t: string) =>
    t === 'cancelled' ? r.state === 'cancelled'
      : r.state === 'cancelled' ? false
        : t === 'draft' ? r.state === 'draft'
          : t === 'topay' ? r.b.balance > 0
            : t === 'overdue' ? r.state === 'overdue'
              : t === 'paid' ? r.state === 'paid'
                : t === 'courier' ? r.b.billType === 'freight'
                  : true;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = rows.filter((r) => {
      const { b } = r;
      if (!inTab(r, tab)) return false;
      if (only === 'due7' && !(b.balance > 0 && r.due && r.due >= today && r.due <= week)) return false;
      if (only === 'month' && !(b.status === 'posted' && r.day.slice(0, 7) === month)) return false;
      if (only === 'check' && !b.needsPaymentCheck) return false;
      if (only === 'noscan' && b.documentUrl) return false;
      if (only === 'nogstin' && b.vendorGstin) return false;
      if (supplier && b.vendorName !== supplier) return false;
      if (project && b.project !== project && !(Array.isArray(b.items) && b.items.some((i: any) => i.project === project))) return false;
      if (from && r.day < from) return false;
      if (to && r.day > to) return false;
      if (!q) return true;
      return [b.invoiceNumber, b.vendorName, b.vendorGstin, b.notes, ...(Array.isArray(b.items) ? b.items.map((i: any) => i.name) : [])]
        .some((v) => String(v || '').toLowerCase().includes(q));
    });
    const value = SORT[sort.key];
    return list.sort((x, y) => {
      const a = value(x);
      const c = value(y);
      return (a < c ? -1 : a > c ? 1 : 0) * sort.dir;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, tab, only, search, supplier, project, from, to, sort]);

  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const current = Math.min(page, pages);
  const visible = filtered.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);

  const suppliers = useMemo(() => Array.from(new Set(bills.map((b) => b.vendorName).filter(Boolean))).sort(), [bills]);
  const projects = useMemo(
    () =>
      Array.from(new Set(bills.flatMap((b) => (Array.isArray(b.items) ? b.items.map((i: any) => i.project || b.project) : [b.project])).filter(Boolean)))
        .filter((p) => p !== 'Several projects')
        .sort() as string[],
    [bills],
  );
  const filtersOn = Boolean(only || search || supplier || project || from || to);

  const exportExcel = async () => {
    const XLSX = await import('xlsx');
    const sheet = XLSX.utils.json_to_sheet(
      filtered.map((r) => ({
        'Bill number': r.b.invoiceNumber,
        'Bill date': r.day,
        Supplier: r.b.vendorName,
        GSTIN: r.b.vendorGstin || '',
        Project: r.b.project || '',
        'Before GST': Number(r.b.subtotal) || 0,
        CGST: Number(r.b.cgst) || 0,
        SGST: Number(r.b.sgst) || 0,
        IGST: Number(r.b.igst) || 0,
        'Other charges': Number(r.b.otherCharges) || 0,
        'Round-off': Number(r.b.roundOff) || 0,
        Total: Number(r.b.grandTotal) || 0,
        Paid: r.state === 'draft' || r.state === 'cancelled' ? 0 : r.b.paidAmount,
        Balance: r.b.balance,
        'Due date': r.due || '',
        Status: BILL_STATE_LABEL[r.state],
        Scan: r.b.documentUrl ? 'Yes' : 'No',
      })),
    );
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, 'Bills');
    XLSX.writeFile(book, `bills-${today}.xlsx`);
  };

  const openBill = (id: string) => {
    setNotice(null);
    setOpenId(id);
  };

  if (error && bills.length === 0) {
    return <ErrorStateCard message={error.message} status={error.status} isNetworkError={error.isNetworkError} onRetry={fetchBills} />;
  }

  const gstMonth = thisMonth.reduce((s, r) => s + (Number(r.b.totalTax) || 0), 0);
  const cards = [
    { label: 'To pay', value: inr(sumBalance(owed)), hint: countOf(owed.length, 'bill'), go: { tab: 'topay', only: '' }, on: tab === 'topay' && !only },
    { label: 'Overdue', value: inr(sumBalance(overdue)), hint: countOf(overdue.length, 'bill'), go: { tab: 'overdue', only: '' }, on: tab === 'overdue' && !only, alert: overdue.length > 0 },
    { label: 'Due in 7 days', value: inr(sumBalance(due7)), hint: countOf(due7.length, 'bill'), go: { tab: '', only: 'due7' }, on: only === 'due7' },
    { label: 'Input GST this month', value: inr(gstMonth), hint: countOf(thisMonth.length, 'bill'), go: { tab: '', only: 'month' }, on: only === 'month' },
  ];

  const Th = ({ k, children, right }: { k: SortKey; children: React.ReactNode; right?: boolean }) => (
    <th
      className={`whitespace-nowrap px-3 py-2.5 ${right ? 'text-right' : 'text-left'}`}
      aria-sort={sort.key === k ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}
    >
      <button
        type="button"
        onClick={() => setSort((s) => ({ key: k, dir: s.key === k ? (-s.dir as 1 | -1) : 1 }))}
        className="inline-flex items-center gap-1 font-bold hover:text-crm-blue"
      >
        {children}
        {sort.key === k && (sort.dir === 1 ? <ArrowUp size={12} aria-hidden="true" /> : <ArrowDown size={12} aria-hidden="true" />)}
      </button>
    </th>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-bold text-slate-950 dark:text-white sm:text-2xl">Purchase bills</h1>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => void exportExcel()} disabled={!filtered.length} className={`${plainBtn} disabled:opacity-50`}>
            <Download size={15} aria-hidden="true" /> Excel
          </button>
          <button type="button" onClick={() => setCourier(true)} className={plainBtn}>
            <Truck size={15} aria-hidden="true" /> Courier bill
          </button>
          <button type="button" onClick={() => setForm({ bill: null })} className="btn-primary inline-flex items-center gap-1.5 px-4 py-2 text-sm font-bold">
            <Plus size={15} aria-hidden="true" /> New bill
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {cards.map((c) => (
          <button
            key={c.label}
            type="button"
            aria-pressed={c.on}
            onClick={() => set(c.on ? { tab: '', only: '' } : c.go)}
            className={`rounded-xl border bg-white p-3 text-left transition-colors dark:bg-[#181B26] ${
              c.on ? 'border-crm-blue ring-1 ring-crm-blue' : 'border-slate-200 hover:border-slate-400 dark:border-[#2A3042] dark:hover:border-slate-500'
            }`}
          >
            <span className="block text-xs font-semibold text-slate-600 dark:text-slate-400">{c.label}</span>
            <span className={`block truncate text-lg font-bold tabular-nums ${c.alert ? 'text-red-600 dark:text-red-400' : 'text-slate-950 dark:text-white'}`}>
              {loading && !bills.length ? '...' : c.value}
            </span>
            <span className="block text-xs text-slate-500">{c.hint}</span>
          </button>
        ))}
      </div>

      {notice && (
        <p role="status" className="flex items-center justify-between gap-3 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm text-emerald-900 dark:border-emerald-500/40 dark:bg-emerald-500/10 dark:text-emerald-200">
          {notice}
          <button type="button" aria-label="Dismiss" onClick={() => setNotice(null)}><X size={15} /></button>
        </p>
      )}
      {error && (
        <p role="alert" className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-500/40 dark:bg-red-500/10 dark:text-red-200">
          {error.message} The list below may be out of date.{' '}
          <button type="button" onClick={() => void fetchBills()} className="font-bold underline">Try again</button>
        </p>
      )}
      {toCheck.length > 0 && only !== 'check' && (
        <p className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200">
          <AlertTriangle size={15} aria-hidden="true" />
          {toCheck.length} {toCheck.length === 1 ? 'bill is' : 'bills are'} marked paid, but no payment is recorded.
          <button type="button" onClick={() => set({ tab: '', only: 'check' })} className="font-bold underline">Check them</button>
        </p>
      )}

      <div className="flex gap-1 overflow-x-auto border-b border-slate-200 dark:border-[#2A3042]" role="tablist" aria-label="Bills by status">
        {TABS.map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            onClick={() => set({ tab: key === 'all' ? '' : key, only: '' })}
            className={`whitespace-nowrap border-b-2 px-3 py-2 text-sm font-semibold ${
              tab === key ? 'border-crm-blue text-crm-blue' : 'border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
            }`}
          >
            {label} <span className="text-xs font-normal">{rows.filter((r) => inTab(r, key)).length}</span>
          </button>
        ))}
      </div>

      <div className="grid grid-cols-2 items-end gap-2 sm:flex sm:flex-wrap">
        <div className="relative col-span-2 min-w-[220px] flex-1">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
          <input aria-label="Search bills" placeholder="Bill number, supplier, GSTIN or item" value={search} onChange={(e) => set({ search: e.target.value })} className={`${control} w-full pl-9`} />
        </div>
        <select aria-label="Supplier" value={supplier} onChange={(e) => set({ supplier: e.target.value })} className={`${control} w-full sm:w-auto sm:max-w-[180px]`}>
          <option value="">All suppliers</option>
          {suppliers.map((s) => <option key={s}>{s}</option>)}
        </select>
        {projects.length > 1 && (
          <select aria-label="Project" value={project} onChange={(e) => set({ project: e.target.value })} className={`${control} w-full sm:w-auto sm:max-w-[180px]`}>
            <option value="">All projects</option>
            {projects.map((p) => <option key={p}>{p}</option>)}
          </select>
        )}
        <select aria-label="Show only" value={only} onChange={(e) => set({ only: e.target.value })} className={`${control} col-span-2 sm:col-span-1`}>
          <option value="">Any bill</option>
          <option value="due7">Due in 7 days</option>
          <option value="month">This month</option>
          <option value="noscan">No scan</option>
          <option value="nogstin">No GSTIN</option>
          <option value="check">Payment to check</option>
        </select>
        <label className="text-xs text-slate-600 dark:text-slate-400">
          From
          <input type="date" value={from} max={to || undefined} onChange={(e) => set({ from: e.target.value })} className={`${control} block w-full`} />
        </label>
        <label className="text-xs text-slate-600 dark:text-slate-400">
          To
          <input type="date" value={to} min={from || undefined} onChange={(e) => set({ to: e.target.value })} className={`${control} block w-full`} />
        </label>
        {filtersOn && (
          <button type="button" onClick={() => set({ only: '', search: '', supplier: '', project: '', from: '', to: '' })} className="px-2 py-2 text-sm font-semibold text-crm-blue hover:underline">
            Clear
          </button>
        )}
      </div>

      {loading && !bills.length ? (
        <div className="py-16 text-center text-sm text-slate-500">
          <RefreshCw size={20} className="mx-auto mb-2 animate-spin text-crm-blue" aria-hidden="true" />
          Loading bills...
        </div>
      ) : !filtered.length ? (
        <div className="rounded-xl border border-dashed border-slate-300 py-14 text-center dark:border-[#2A3042]">
          <Receipt size={28} className="mx-auto mb-2 text-slate-400" aria-hidden="true" />
          <p className="font-semibold text-slate-900 dark:text-white">{bills.length ? 'No bills match this view' : 'No bills yet'}</p>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            {bills.length ? 'Choose another tab or clear the filters.' : 'Add your first supplier bill to track what you owe and your input GST.'}
          </p>
          {!bills.length && (
            <button type="button" onClick={() => setForm({ bill: null })} className="btn-primary mt-4 px-4 py-2 text-sm font-bold">New bill</button>
          )}
        </div>
      ) : (
        <>
          {/* Phone: cards */}
          <ul className="space-y-2 md:hidden">
            {visible.map((r) => (
              <li key={r.b.id}>
                <button type="button" onClick={() => openBill(r.b.id)} className="w-full rounded-xl border border-slate-200 bg-white p-3 text-left dark:border-[#2A3042] dark:bg-[#181B26]">
                  <span className="flex items-center justify-between gap-2">
                    <span className="truncate font-bold text-slate-950 dark:text-white">{r.b.vendorName}</span>
                    <StateBadge r={r} />
                  </span>
                  <span className="mt-1 flex items-center justify-between gap-2 text-sm text-slate-600 dark:text-slate-400">
                    <span className="truncate">{r.b.invoiceNumber || 'No number'} · {r.day || 'No date'}</span>
                    <span className="font-bold tabular-nums text-slate-950 dark:text-white">{inr(r.b.grandTotal)}</span>
                  </span>
                  {r.b.balance > 0 && (
                    <span className="mt-1 flex justify-between text-sm text-slate-600 dark:text-slate-400">
                      <span>{r.due ? `Due ${r.due}` : 'No due date'}</span>
                      <span className="tabular-nums">Balance {inr(r.b.balance)}</span>
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>

          {/* Computer: table */}
          <div className="hidden overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-[#2A3042] dark:bg-[#141722] md:block">
            <table className="w-full text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs text-slate-700 dark:border-[#2A3042] dark:bg-[#181B26] dark:text-slate-300">
                <tr>
                  <Th k="number">Bill</Th>
                  <Th k="day">Date</Th>
                  <Th k="supplier">Supplier</Th>
                  <Th k="due">Due</Th>
                  <Th k="total" right>Total</Th>
                  <Th k="balance" right>Balance</Th>
                  <th className="px-3 py-2.5 text-left font-bold">Status</th>
                  <th className="px-3 py-2.5"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-900 dark:divide-[#2A3042]/60 dark:text-slate-100">
                {visible.map((r) => (
                  <tr key={r.b.id} onClick={() => openBill(r.b.id)} className="cursor-pointer hover:bg-slate-50 dark:hover:bg-white/[0.03]">
                    <td className="px-3 py-2.5">
                      <button type="button" onClick={(e) => { e.stopPropagation(); openBill(r.b.id); }} className="inline-flex items-center gap-1.5 whitespace-nowrap text-left font-semibold hover:text-crm-blue hover:underline">
                        {r.b.invoiceNumber || 'No number'}
                        {r.b.documentUrl && <Paperclip size={12} className="text-slate-400" aria-label="Scan attached" />}
                      </button>
                      <span className="block text-xs text-slate-500">
                        {r.b.billType === 'freight' ? 'Courier' : countOf(Array.isArray(r.b.items) ? r.b.items.length : 0, 'item')}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 tabular-nums">{r.day || '-'}</td>
                    <td className="max-w-[260px] px-3 py-2.5">
                      <span className="block truncate">{r.b.vendorName}</span>
                      <span className="block text-xs text-slate-500">{r.b.vendorGstin || 'No GSTIN'}</span>
                    </td>
                    <td className={`whitespace-nowrap px-3 py-2.5 tabular-nums ${r.state === 'overdue' ? 'font-semibold text-red-600 dark:text-red-400' : ''}`}>{r.b.balance > 0 ? r.due || 'Not set' : '-'}</td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right font-semibold tabular-nums">{inr(r.b.grandTotal)}</td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums">{r.b.balance > 0 ? inr(r.b.balance) : '-'}</td>
                    <td className="px-3 py-2.5">
                      <StateBadge r={r} />
                      {r.b.needsPaymentCheck && <span className="mt-0.5 block text-xs text-amber-700 dark:text-amber-300">Check payment</span>}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right">
                      <button type="button" onClick={(e) => { e.stopPropagation(); setSoftCopy(r.b); }} title="View the uploaded file and our soft copy" className="mr-1.5 rounded-lg border border-slate-300 px-3 py-1 text-xs font-bold hover:bg-slate-100 dark:border-[#2A3042] dark:hover:bg-white/5">
                        View
                      </button>
                      {r.b.balance > 0 && r.b.supplierId && (
                        <button type="button" onClick={(e) => { e.stopPropagation(); setPayBill(r.b); }} className="rounded-lg border border-slate-300 px-3 py-1 text-xs font-bold hover:bg-slate-100 dark:border-[#2A3042] dark:hover:bg-white/5">
                          Pay
                        </button>
                      )}
                      {r.state === 'draft' && (
                        <button type="button" onClick={(e) => { e.stopPropagation(); setForm({ bill: r.b }); }} className="rounded-lg border border-slate-300 px-3 py-1 text-xs font-bold hover:bg-slate-100 dark:border-[#2A3042] dark:hover:bg-white/5">
                          Finish
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-slate-600 dark:text-slate-400">
            <span>
              {countOf(filtered.length, 'bill')}, total {inr(filtered.reduce((s, r) => s + (Number(r.b.grandTotal) || 0), 0))}
            </span>
            {pages > 1 && (
              <span className="flex items-center gap-2">
                <button type="button" disabled={current === 1} onClick={() => setPage(current - 1)} className={`${plainBtn} disabled:opacity-40`}>Previous</button>
                Page {current} of {pages}
                <button type="button" disabled={current === pages} onClick={() => setPage(current + 1)} className={`${plainBtn} disabled:opacity-40`}>Next</button>
              </span>
            )}
          </div>
        </>
      )}

      <BillDetailPanel
        billId={openId}
        onClose={() => setOpenId(null)}
        onEdit={(bill) => {
          setOpenId(null);
          setForm({ bill });
        }}
        onPay={(bill) => {
          setOpenId(null);
          setPayBill(bill);
        }}
        onView={(bill) => {
          setOpenId(null);
          setSoftCopy(bill);
        }}
        onChanged={(message) => {
          setOpenId(null);
          setNotice(message);
          void fetchBills();
        }}
      />
      <BillFormModal
        isOpen={Boolean(form)}
        bill={form?.bill}
        onClose={() => setForm(null)}
        onSaved={(bill) => {
          setNotice(bill.status === 'draft' ? 'Draft saved.' : `Bill ${bill.invoiceNumber} saved.`);
          void fetchBills();
        }}
      />
      {payBill && (
        <UnifiedRecordPaymentModal
          isOpen
          partyType="supplier"
          defaultPartyId={payBill.supplierId}
          defaultInvoiceId={payBill.id}
          defaultAmount={payBill.balance}
          onClose={() => setPayBill(null)}
          onSuccess={(msg) => {
            setPayBill(null);
            setNotice(msg || 'Payment recorded.');
            void fetchBills();
          }}
        />
      )}
      <CourierBillModal isOpen={courier} onClose={() => setCourier(false)} onSaved={() => void fetchBills()} />
      <DigitalSoftCopyModal isOpen={Boolean(softCopy)} onClose={() => setSoftCopy(null)} bill={softCopy} />
    </div>
  );
};
