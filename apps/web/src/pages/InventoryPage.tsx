/** Inventory: one row per item and one stock figure, with movements, transfers and a shared buying list. */
import { useCreated } from '../contexts/QuickCreateContext';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { AlertTriangle, ChevronDown, Copy, Download, ListChecks, Tags, Plus, RefreshCw, Search, Upload, Warehouse as WarehouseIcon, X } from 'lucide-react';
import { inventoryApi } from '../services/api';
import { inr, todayLocal } from '../utils/billTotals';
import { useAllowedPages } from '../hooks/useAllowedPages';
import { PROJECTS_ON } from '../utils/business';
import { ErrorStateCard } from '../components/common/ErrorStateCard';
import { BillFormModal, BillFormPrefill } from '../components/inventory/BillFormModal';
import { BulkItemsModal, StockCheckModal, WarehousesModal } from '../components/inventory/InventoryDialogs';
import { BuyLine, BuyListTab, MovementsTab, TransfersTab, moveOldBuyList } from '../components/inventory/InventoryTabs';
import { ItemDetailPanel } from '../components/inventory/ItemDetailPanel';
import { ItemFormModal } from '../components/inventory/ItemFormModal';
import { ListUploadModal } from '../components/inventory/ListUploadModal';
import CheckListModal from '../components/inventory/CheckListModal';
import DuplicatesModal from '../components/inventory/DuplicatesModal';
import TidyCategoriesModal from '../components/inventory/TidyCategoriesModal';
import { SimpleKind, SimpleList, SimpleStockModal } from '../components/inventory/SimpleStock';
import { ItemImportModal } from '../components/inventory/ItemImportModal';
import { AddToListModal } from '../components/inventory/AddToListModal';
import { ProjectItemsTab } from '../components/inventory/ProjectItemsTab';
import { ProductPartsModal, ProductsTab } from '../components/inventory/ProductsTab';
import { ActionKind, StockActionModal } from '../components/inventory/StockActionModal';
import {
  Empty, ErrorNote, InventoryLists, Loading, Pager, Photo, STATUS_LABEL, SortHead, StatusBadge, StockRow, control, countOf, dayOf, mainBtn, num, plainBtn, serverMessage, tableBox, tbodyCls, theadCls,
} from '../components/inventory/inventoryUi';

interface ListData {
  items: StockRow[];
  total: number;
  page: number;
  pages: number;
  canSeeCost: boolean;
  mode: 'full' | 'stock' | 'make';
  cards: { items: number; services: number; value: number | null; low: number; out: number; idle: number; idleValue: number | null; toCheck: number };
  filters: InventoryLists;
}

const TABS = [['items', 'Items'], ['low', 'Low stock'], ['products', 'Products'], ['projects', 'Project items'], ['movements', 'Movements'], ['transfers', 'Transfers'], ['buy', 'Buying list']] as const;
/** Links from older versions and other pages */
const OLD_TABS: Record<string, string> = { buy_list: 'buy', shortages: 'low', stock: 'items', library: 'items', master_stock: 'items' };
const FILTERS = ['search', 'category', 'warehouse', 'project', 'supplier', 'status', 'sort', 'dir'] as const;
const noLists: InventoryLists = { categories: [], projects: [], suppliers: [], warehouses: [] };

export default function InventoryPage() {
  const { canCreateEdit, canDelete: canDeleteOn } = useAllowedPages();
  const canManage = canCreateEdit('inventory');
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();

  const [data, setData] = useState<ListData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ status?: number; message: string; isNetworkError: boolean } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [selected, setSelected] = useState<string[]>([]);
  const [buyLines, setBuyLines] = useState<BuyLine[] | null>(null);
  const [buyError, setBuyError] = useState<string | null>(null);

  const [openId, setOpenId] = useState<string | null>(null);
  const [form, setForm] = useState<{ item: StockRow | null; product?: boolean } | null>(null);
  const [partsOf, setPartsOf] = useState<string | null>(null);
  const [addTo, setAddTo] = useState<string[] | null>(null);
  const [action, setAction] = useState<{ item: StockRow; kind: ActionKind } | null>(null);
  const [bill, setBill] = useState<{ prefill: BillFormPrefill; buyId?: string } | null>(null);
  const [dialog, setDialog] = useState<'list' | 'import' | 'warehouses' | 'checks' | 'bulk' | 'check' | 'duplicates' | 'categories' | null>(null);
  const [menu, setMenu] = useState(false);

  // Filters live in the address, so a filtered list can be bookmarked, shared and survives a refresh
  const get = useCallback((k: string) => params.get(k) || '', [params]);
  const set = useCallback(
    (patch: Record<string, string>) =>
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (!('page' in patch)) next.delete('page');
          for (const [k, v] of Object.entries(patch)) {
            if (v) next.set(k, v);
            else next.delete(k);
          }
          return next;
        },
        { replace: true },
      ),
    [setParams],
  );

  const rawTab = get('tab');
  const tab = OLD_TABS[rawTab] || (TABS.some(([k]) => k === rawTab) ? rawTab : 'items');
  const isList = tab === 'items' || tab === 'low';

  useEffect(() => {
    if (rawTab === 'bills') navigate('/bills', { replace: true });
    if (params.get('action') === 'create') setForm({ item: null });
    if (params.has('action') || params.has('_t')) set({ action: '', _t: '' });
  }, [rawTab, params, navigate, set]);

  useCreated(['item', 'bill'], () => void load());
  // How much this company wants to see comes with the list itself
  const simple = Boolean(data && data.mode !== 'full');
  const makes = data?.mode !== 'stock';

  const query = useMemo(() => {
    const q: Record<string, string> = {};
    for (const k of [...FILTERS, 'page']) if (params.get(k)) q[k] = params.get(k)!;
    if (tab === 'low') q.status = q.status === 'out' ? 'out' : 'needs';
    if (simple && makes) q.kind = 'materials'; // products have their own tab
    if (!isList) for (const k of FILTERS) delete q[k]; // the cards still need their numbers
    return q;
  }, [params, tab, isList, simple, makes]);
  const queryKey = JSON.stringify(query);

  const request = useRef(0);
  const load = useCallback(async () => {
    const mine = ++request.current;
    setLoading(true);
    try {
      const res = await inventoryApi.getItems(JSON.parse(queryKey));
      if (mine !== request.current) return;
      setData(res.data);
      setError(null);
    } catch (err: any) {
      if (mine !== request.current) return;
      setError({ status: err.response?.status, message: serverMessage(err, 'The inventory could not be loaded.'), isNetworkError: !err.response });
    } finally {
      if (mine === request.current) setLoading(false);
    }
  }, [queryKey]);

  useEffect(() => {
    const t = setTimeout(() => void load(), 150); // typing in the search box sends one request
    return () => clearTimeout(t);
  }, [load, version]);

  const loadBuyList = useCallback(async () => {
    try {
      const res = await inventoryApi.getBuyList();
      setBuyLines(res.data);
      setBuyError(null);
    } catch (err) {
      setBuyError(serverMessage(err, 'The buying list could not be loaded.'));
    }
  }, []);

  useEffect(() => {
    void (async () => {
      if (canManage && localStorage.getItem('crm_inventory_buy_list')) {
        const all = await inventoryApi.getItems({ all: 1 }).catch(() => null);
        if (all) await moveOldBuyList(all.data.items);
      }
      await loadBuyList();
    })();
  }, [canManage, loadBuyList]);

  const done = (message: string) => {
    setNotice(message);
    setProblem(null);
    setVersion((v) => v + 1);
  };

  const addToBuyList = async (items: StockRow[]) => {
    setProblem(null);
    const goods = items.filter((i) => !i.isService);
    // A line already on the list keeps the quantity someone typed
    const onList = new Set((buyLines || []).map((l) => l.skuId));
    const fresh = goods.filter((i) => !onList.has(i.id));
    if (!fresh.length) return setNotice(goods.length ? 'Already on the buying list.' : 'Services are not bought for stock.');
    try {
      const res = await inventoryApi.addToBuyList(fresh.map((i) => ({ skuId: i.id, quantity: i.toBuy || i.reorderQty || 1 })));
      setBuyLines(res.data);
      setNotice(`${fresh.length === 1 ? fresh[0].name : countOf(fresh.length, 'item')} added to the buying list.`);
      setSelected([]);
    } catch (err) {
      setProblem(serverMessage(err, 'The buying list could not be changed.'));
    }
  };

  const addAllLow = async () => {
    try {
      const res = await inventoryApi.getItems({ all: 1, status: 'needs' });
      await addToBuyList(res.data.items);
    } catch (err) {
      setProblem(serverMessage(err, 'The low items could not be loaded.'));
    }
  };

  const exportExcel = async () => {
    setProblem(null);
    try {
      const { page: _page, ...filters } = query;
      const { data: all } = await inventoryApi.getItems({ ...filters, all: 1 });
      const XLSX = await import('xlsx');
      const book = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(
        book,
        // Same headings as the import sheet, so the file can be changed and imported again
        XLSX.utils.json_to_sheet(
          (all.items as StockRow[]).map((i) => ({
            'Item code': i.skuCode, Name: i.name, Category: i.category, Unit: i.unit, HSN: i.hsnCode || '', 'GST rate': i.taxRate,
            ...(all.canSeeCost && !simple ? { 'Buying price': i.costPrice, 'Average cost': i.avgCost, Value: i.value } : {}),
            'Selling price': i.unitPrice, 'Low level': i.reorderPoint, 'Buy quantity': i.reorderQty, 'In stock': i.isService ? '' : i.onHand,
            Reserved: i.isService ? '' : i.reserved, Available: i.isService ? '' : i.available, Supplier: i.supplier?.name || '',
            Projects: i.projects.filter((p) => p.held > 0).map((p) => `${p.project}: ${p.held}`).join(', '),
            Status: STATUS_LABEL[i.status], 'Last moved': i.lastMovedAt ? i.lastMovedAt.slice(0, 10) : '',
          })),
        ),
        'Inventory',
      );
      XLSX.writeFile(book, `inventory-${todayLocal()}.xlsx`);
    } catch (err) {
      setProblem(serverMessage(err, 'The Excel file could not be made.'));
    }
  };

  const newBill = (i: { id: string; skuCode: string; name: string; unit: string; hsnCode: string | null; costPrice: number | null; taxRate: number; supplier: { id: string } | null; isService?: boolean; quantity?: number; project?: string }, buyId?: string) =>
    setBill({
      buyId,
      prefill: {
        supplierId: i.supplier?.id,
        line: {
          kind: i.isService ? 'service' : 'goods', skuId: i.id, skuCode: i.skuCode, name: i.name, unit: i.unit, hsnCode: i.hsnCode || '',
          unitPrice: i.costPrice ? String(i.costPrice) : '', taxRate: String(i.taxRate), quantity: String(i.quantity || 1), ...(i.project ? { project: i.project } : {}),
        },
      },
    });

  if (error && !data) return <ErrorStateCard message={error.message} status={error.status} isNetworkError={error.isNetworkError} onRetry={load} />;

  const lists = data?.filters || noLists;
  const rows = data?.items || [];
  const cards = data?.cards;
  const status = get('status');
  const filtersOn = Boolean(get('search') || get('category') || get('warehouse') || get('project') || get('supplier') || (status && tab === 'items'));
  const clear = { search: '', category: '', warehouse: '', project: '', supplier: '', status: '' };
  const sort = get('sort') || 'name';
  const dir = get('dir');
  const onSort = (k: string) => set({ sort: k === 'name' ? '' : k, dir: sort === k && dir !== 'desc' ? 'desc' : '' });
  const toggle = (id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const allOnPage = rows.length > 0 && rows.every((r) => selected.includes(r.id));

  const cardList = cards
    ? [
        ...(cards.value !== null && !simple ? [{ label: 'Stock value', value: inr(cards.value), hint: countOf(cards.items, 'item'), go: { tab: '', ...clear, sort: 'value', dir: 'desc' }, on: tab === 'items' && sort === 'value' && !filtersOn }] : [{ label: 'Items', value: num(cards.items), hint: simple ? 'In your inventory' : countOf(cards.services, 'service'), go: { tab: '', ...clear }, on: false }]),
        { label: 'Low stock', value: num(cards.low), hint: 'At or below their low level', go: { tab: '', ...clear, status: 'low' }, on: tab === 'items' && status === 'low', tone: cards.low > 0 ? 'text-amber-700 dark:text-amber-300' : '' },
        { label: 'Out of stock', value: num(cards.out), hint: 'Nothing left', go: { tab: '', ...clear, status: 'out' }, on: tab === 'items' && status === 'out', tone: cards.out > 0 ? 'text-red-600 dark:text-red-400' : '' },
        { label: 'Not moved in 90 days', value: num(cards.idle), hint: cards.idleValue !== null && !simple ? `${inr(cards.idleValue)} of stock` : 'Still in stock', go: { tab: '', ...clear, status: 'idle' }, on: tab === 'items' && status === 'idle' },
      ]
    : [];

  const manyPlaces = lists.warehouses.length > 1;
  const tabs = TABS.filter(([k]) => !simple || ((k !== 'transfers' || manyPlaces) && ((k !== 'products' && k !== 'projects') || makes))).map(([k, label]): [string, string] => [k, simple && k === 'items' ? 'Materials' : simple && k === 'movements' ? 'History' : label]);

  const qtyCell = (r: StockRow, n: number) => (r.isService ? '-' : num(n));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-bold text-slate-950 dark:text-white sm:text-2xl">Inventory</h1>
        <div className="flex flex-wrap gap-2">
          <div className="relative" onBlur={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setMenu(false)} onKeyDown={(e) => e.key === 'Escape' && setMenu(false)}>
            <button type="button" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu((m) => !m)} className={plainBtn}>More <ChevronDown size={14} aria-hidden="true" /></button>
            {menu && (
              <div role="menu" className="absolute right-0 z-30 mt-1 w-52 overflow-hidden rounded-lg border border-slate-200 bg-white py-1 shadow-xl dark:border-[#2A3042] dark:bg-[#181B26]">
                {[
                  { label: 'Download Excel', icon: Download, run: () => void exportExcel(), show: true },
                  { label: 'Import full sheet', icon: Upload, run: () => setDialog('import'), show: canManage },
                  { label: 'Possible duplicates', icon: Copy, run: () => setDialog('duplicates'), show: true },
                  { label: 'Tidy categories', icon: Tags, run: () => setDialog('categories'), show: canManage },
                  { label: 'Warehouses', icon: WarehouseIcon, run: () => setDialog('warehouses'), show: canManage },
                ].filter((o) => o.show).map((o) => (
                  <button key={o.label} type="button" role="menuitem" onClick={() => { setMenu(false); o.run(); }} className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-slate-800 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-white/5">
                    <o.icon size={15} aria-hidden="true" /> {o.label}
                  </button>
                ))}
              </div>
            )}
          </div>
          {canManage && <button type="button" onClick={() => setDialog('check')} className={plainBtn}><ListChecks size={15} aria-hidden="true" /> Check a list</button>}
          {canManage && <button type="button" onClick={() => setDialog('list')} className={plainBtn}><Upload size={15} aria-hidden="true" /> Upload a list</button>}
          {canManage && <button type="button" onClick={() => setForm({ item: null })} className={mainBtn}><Plus size={15} aria-hidden="true" /> {simple ? 'New material' : 'New item'}</button>}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {(cardList.length ? cardList : Array.from({ length: 4 }, () => null)).map((c, n) =>
          c ? (
            <button
              key={c.label}
              type="button"
              aria-pressed={c.on}
              onClick={() => set(c.on ? { ...clear, sort: '', dir: '' } : { sort: '', dir: '', ...c.go })}
              className={`rounded-xl border bg-white p-3 text-left transition-colors dark:bg-[#181B26] ${c.on ? 'border-crm-blue ring-1 ring-crm-blue' : 'border-slate-200 hover:border-slate-400 dark:border-[#2A3042] dark:hover:border-slate-500'}`}
            >
              <span className="block text-xs font-semibold text-slate-600 dark:text-slate-400">{c.label}</span>
              <span className={`block truncate text-lg font-bold tabular-nums ${('tone' in c && c.tone) || 'text-slate-950 dark:text-white'}`}>{c.value}</span>
              <span className="block truncate text-xs text-slate-600 dark:text-slate-400">{c.hint}</span>
            </button>
          ) : (
            <div key={n} className="h-[82px] animate-pulse rounded-xl border border-slate-200 bg-slate-100 dark:border-[#2A3042] dark:bg-[#181B26]" />
          ),
        )}
      </div>

      {notice && (
        <p role="status" className="flex items-center justify-between gap-3 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm text-emerald-900 dark:border-emerald-500/40 dark:bg-emerald-500/10 dark:text-emerald-200">
          {notice}
          <button type="button" aria-label="Dismiss" onClick={() => setNotice(null)}><X size={15} /></button>
        </p>
      )}
      <ErrorNote>{problem || (error && `${error.message} The list below may be out of date.`)}</ErrorNote>
      {!!cards?.toCheck && (
        <p className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200">
          <AlertTriangle size={15} aria-hidden="true" />
          {cards.toCheck === 1 ? '1 item had' : `${cards.toCheck} items had`} two different stock numbers.
          {canManage && <button type="button" onClick={() => setDialog('checks')} className="font-bold underline">Choose the right ones</button>}
        </p>
      )}

      <div className="flex gap-1 overflow-x-auto border-b border-slate-200 dark:border-[#2A3042]" role="tablist" aria-label="Inventory">
        {tabs.map(([key, label]) => {
          const n = key === 'low' ? (cards ? cards.low + cards.out : 0) : key === 'buy' ? buyLines?.length || 0 : 0;
          return (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={tab === key}
              onClick={() => { setSelected([]); set({ tab: key === 'items' ? '' : key, ...clear, kind: '', from: '', to: '', sort: '', dir: '', open: '' }); }}
              className={`whitespace-nowrap border-b-2 px-3 py-2 text-sm font-semibold ${tab === key ? 'border-crm-blue text-crm-blue' : 'border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'}`}
            >
              {label} {n > 0 && <span className="text-xs font-normal">{n}</span>}
            </button>
          );
        })}
      </div>

      {tab === 'products' && <ProductsTab canManage={canManage} warehouses={lists.warehouses} version={version} onOpen={setOpenId} onChanged={done} onEdit={setPartsOf} simple={simple} onUpload={() => setDialog('list')} />}
      {tab === 'projects' && (
        <ProjectItemsTab
          canManage={canManage} projectId={get('open')} onProject={(id) => set({ open: id })}
          onChanged={(message) => { done(message); void loadBuyList(); }} onBuyList={() => set({ tab: 'buy', open: '' })}
        />
      )}
      {tab === 'movements' && <MovementsTab get={get} set={set} warehouses={lists.warehouses} version={version} onOpen={setOpenId} />}
      {tab === 'transfers' && <TransfersTab warehouses={lists.warehouses} canManage={canManage} version={version} onChanged={done} onOpen={setOpenId} onAddWarehouse={() => setDialog('warehouses')} />}
      {tab === 'buy' && (
        <BuyListTab
          lines={buyLines} error={buyError} canManage={canManage} canSeeCost={Boolean(data?.canSeeCost) && !simple} onReload={loadBuyList} onOpen={setOpenId}
          onBill={(l) => newBill({ ...l, id: l.skuId }, l.id)} onAddLow={() => void addAllLow()} lowCount={cards ? cards.low + cards.out : 0}
        />
      )}

      {isList && (
        <>
          <div className="grid grid-cols-2 items-center gap-2 sm:flex sm:flex-wrap">
            <div className="relative col-span-2 min-w-[220px] flex-1">
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
              <input aria-label="Search items" placeholder={simple ? 'Name or place' : 'Name, code, HSN, supplier or project'} value={get('search')} onChange={(e) => set({ search: e.target.value })} className={`${control} w-full pl-9`} />
            </div>
            {(
              [
                ['category', 'All categories', lists.categories.map((c) => [c, c])],
                ['supplier', 'All suppliers', lists.suppliers.map((s) => [s.id, s.name])],
                ['project', 'All projects', lists.projects.map((p) => [p, p])],
                ['warehouse', 'All warehouses', lists.warehouses.map((w) => [w.id, w.name])],
              ] as [string, string, string[][]][]
            )
              .filter(([k, , options]) => (options.length > 1 && !(simple && (k === 'supplier' || k === 'project'))) || get(k))
              .map(([k, label, options]) => (
                <select key={k} aria-label={label.replace('All ', '')} value={get(k)} onChange={(e) => set({ [k]: e.target.value })} className={`${control} w-full sm:w-auto sm:max-w-[170px]`}>
                  <option value="">{label}</option>
                  {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
                </select>
              ))}
            {tab === 'items' && (
              <select aria-label="Status" value={status} onChange={(e) => set({ status: e.target.value })} className={`${control} w-full sm:w-auto`}>
                <option value="">Any status</option>
                <option value="ok">In stock</option>
                <option value="low">Low</option>
                <option value="out">Out of stock</option>
                <option value="idle">Not moved in 90 days</option>
                <option value="service">Services</option>
                {(!!cards?.toCheck || status === 'check') && <option value="check">Number to check</option>}
              </select>
            )}
            {filtersOn && <button type="button" onClick={() => set(clear)} className="px-2 py-2 text-sm font-semibold text-crm-blue hover:underline">Clear</button>}
            {tab === 'low' && canManage && rows.length > 0 && (
              <button type="button" onClick={() => void addAllLow()} className={`${mainBtn} col-span-2`}>Put all on the buying list</button>
            )}
          </div>

          {selected.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-crm-blue bg-white px-3 py-2 text-sm dark:bg-[#181B26]">
              <span className="mr-auto font-semibold text-slate-900 dark:text-white">{countOf(selected.length, 'item')} chosen</span>
              <button type="button" onClick={() => setDialog('bulk')} className={plainBtn}>Change details</button>
              <button type="button" onClick={() => void addToBuyList(rows.filter((r) => selected.includes(r.id)))} className={plainBtn}>Add to buying list</button>
              <button type="button" onClick={() => setAddTo(selected)} className={plainBtn}>{PROJECTS_ON ? 'Add to project or product' : 'Add to product'}</button>
              <button type="button" onClick={() => setSelected([])} className={plainBtn}>Clear</button>
            </div>
          )}

          {!data ? (
            <Loading label="Loading items..." />
          ) : !rows.length ? (
            filtersOn ? (
              <Empty title="No items match" text="Change or clear the filters."><button type="button" onClick={() => set(clear)} className={plainBtn}>Clear filters</button></Empty>
            ) : tab === 'low' ? (
              <Empty title="Nothing is low" text="Items appear here when they reach their low stock level." />
            ) : (
              <Empty title="No items yet" text="Add your first item, or bring your list from Excel.">
                {canManage && <><button type="button" onClick={() => setForm({ item: null })} className={mainBtn}>{simple ? 'New material' : 'New item'}</button><button type="button" onClick={() => setDialog('list')} className={plainBtn}>Upload a list</button></>}
              </Empty>
            )
          ) : (
            <div className={loading ? 'opacity-60 transition-opacity' : ''}>
              {simple ? <SimpleList rows={rows} canManage={canManage} onOpen={setOpenId} onAction={(item, kind) => setAction({ item, kind })} /> : <>
              {/* Phone: cards */}
              <ul className="space-y-2 md:hidden">
                {rows.map((r) => (
                  <li key={r.id}>
                    <button type="button" onClick={() => setOpenId(r.id)} className="flex w-full items-center gap-3 rounded-xl border border-slate-200 bg-white p-3 text-left dark:border-[#2A3042] dark:bg-[#181B26]">
                      <Photo src={r.photo} size={44} />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center justify-between gap-2">
                          <span className="truncate font-bold text-slate-950 dark:text-white">{r.name}</span>
                          <StatusBadge status={r.status} />
                        </span>
                        <span className="mt-0.5 flex justify-between gap-2 text-sm text-slate-600 dark:text-slate-400">
                          <span className="truncate">{r.skuCode}</span>
                          {!r.isService && <span className="whitespace-nowrap font-bold tabular-nums text-slate-950 dark:text-white">{num(r.available)} {r.unit}</span>}
                        </span>
                        {r.reserved > 0 && <span className="block text-xs text-slate-600 dark:text-slate-400">{num(r.onHand)} in stock, {num(r.reserved)} reserved</span>}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>

              {/* Computer: table */}
              <div className={`hidden md:block ${tableBox}`}>
                <table className="w-full text-sm">
                  <thead className={theadCls}>
                    <tr>
                      {canManage && (
                        <th className="w-10 px-3 py-2.5">
                          <input type="checkbox" aria-label="Choose all on this page" checked={allOnPage} onChange={() => setSelected(allOnPage ? [] : rows.map((r) => r.id))} />
                        </th>
                      )}
                      <SortHead k="name" sort={sort} dir={dir} onSort={onSort}>Item</SortHead>
                      <SortHead k="category" sort={sort} dir={dir} onSort={onSort}>Category</SortHead>
                      <SortHead k="onHand" sort={sort} dir={dir} onSort={onSort} right>In stock</SortHead>
                      <SortHead k="reserved" sort={sort} dir={dir} onSort={onSort} right>Reserved</SortHead>
                      <SortHead k="available" sort={sort} dir={dir} onSort={onSort} right>Available</SortHead>
                      {data.canSeeCost && <SortHead k="value" sort={sort} dir={dir} onSort={onSort} right>Value</SortHead>}
                      <SortHead k="status" sort={sort} dir={dir} onSort={onSort}>Status</SortHead>
                      {canManage && <th className="px-3 py-2.5"><span className="sr-only">Actions</span></th>}
                    </tr>
                  </thead>
                  <tbody className={tbodyCls}>
                    {rows.map((r) => {
                      const held = r.projects.filter((p) => p.held > 0);
                      const places = r.warehouses.filter((w) => w.onHand);
                      return (
                        <tr key={r.id} onClick={() => setOpenId(r.id)} className="cursor-pointer hover:bg-slate-50 dark:hover:bg-white/[0.03]">
                          {canManage && (
                            <td className="px-3 py-2.5" onClick={(e) => e.stopPropagation()}>
                              <input type="checkbox" aria-label={`Choose ${r.name}`} checked={selected.includes(r.id)} onChange={() => toggle(r.id)} />
                            </td>
                          )}
                          <td className="max-w-[320px] px-3 py-2.5">
                            <span className="flex items-center gap-3">
                              <Photo src={r.photo} />
                              <span className="min-w-0">
                                <button type="button" onClick={(e) => { e.stopPropagation(); setOpenId(r.id); }} className="block max-w-full truncate text-left font-semibold hover:text-crm-blue hover:underline">{r.name}</button>
                                <span className="block truncate text-xs text-slate-600 dark:text-slate-400">{r.skuCode}</span>
                                {places.length > 1 && <span className="block text-xs text-slate-600 dark:text-slate-400">{places.map((w) => `${w.name} ${num(w.onHand)}`).join(', ')}</span>}
                                {held.length > 0 && <span className="block text-xs text-slate-600 dark:text-slate-400">{held.length > 2 ? `Set aside for ${held.length} projects` : `Set aside: ${held.map((p) => `${p.project} ${num(p.held)}`).join(', ')}`}</span>}
                              </span>
                            </span>
                          </td>
                          <td className="max-w-[130px] truncate px-3 py-2.5">{r.category}</td>
                          <td className="px-3 py-2.5 text-right tabular-nums">
                            <span className="whitespace-nowrap font-semibold">{r.isService ? '-' : `${num(r.onHand)} ${r.unit}`}</span>
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums">{r.reserved ? qtyCell(r, r.reserved) : '-'}</td>
                          <td className="px-3 py-2.5 text-right font-semibold tabular-nums">{qtyCell(r, r.available)}</td>
                          {data.canSeeCost && <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums">{r.value === null ? '-' : inr(r.value)}</td>}
                          <td className="px-3 py-2.5">
                            <StatusBadge status={r.status} />
                            {r.idle && <span className="mt-0.5 block text-xs text-slate-600 dark:text-slate-400">Last moved {dayOf(r.lastMovedAt)}</span>}
                            {r.toCheck && <span className="mt-0.5 block text-xs text-amber-700 dark:text-amber-300">Number to check</span>}
                          </td>
                          {canManage && (
                            <td className="whitespace-nowrap px-3 py-2.5 text-right" onClick={(e) => e.stopPropagation()}>
                              {!r.isService && <button type="button" onClick={() => setAction({ item: r, kind: 'in' })} className="rounded-lg border border-slate-300 px-3 py-1 text-xs font-bold hover:bg-slate-100 dark:border-[#2A3042] dark:hover:bg-white/5">In / out</button>}
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              </>}
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm text-slate-600 dark:text-slate-400">
                <span className="flex items-center gap-2">{countOf(data.total, 'item')} {loading && <RefreshCw size={13} className="animate-spin" aria-label="Loading" />}</span>
                <Pager page={data.page} pages={data.pages} onPage={(p) => set({ page: p > 1 ? String(p) : '' })} />
              </div>
            </div>
          )}
        </>
      )}

      <ItemDetailPanel
        simple={simple}
        itemId={openId}
        version={version}
        canManage={canManage}
        canDelete={canDeleteOn('inventory')}
        onClose={() => setOpenId(null)}
        onAction={(item, kind) => setAction({ item, kind })}
        onNewBill={(item) => newBill(item)}
        onEdit={(item) => setForm({ item })}
        onBuy={(item) => { setOpenId(null); void addToBuyList([item]); }}
        onAddTo={(item) => setAddTo([item.id])}
        onDeleted={(message) => { setOpenId(null); done(message); void loadBuyList(); }}
      />
      <ItemFormModal simple={simple} isOpen={Boolean(form)} item={form?.item} lists={lists} canSeeCost={Boolean(data?.canSeeCost)} onClose={() => setForm(null)} onSaved={(message, id) => {
        done(message);
        if (form?.product && id) setPartsOf(id);
      }} />
      <ProductPartsModal itemId={partsOf} onClose={() => setPartsOf(null)} onSaved={done} onNewItem={() => { setPartsOf(null); setForm({ item: null, product: true }); }} />
      <AddToListModal start={addTo} onClose={() => setAddTo(null)} onSaved={(message) => { setSelected([]); done(message); }} />
      <SimpleStockModal item={simple ? action?.item || null : null} kind={(action?.kind || 'in') as SimpleKind} warehouses={lists.warehouses} onClose={() => setAction(null)} onDone={(message) => { setAction(null); done(message); }} />
      <StockActionModal
        item={simple ? null : action?.item || null}
        start={action?.kind}
        warehouses={lists.warehouses}
        canSeeCost={Boolean(data?.canSeeCost)}
        onClose={() => setAction(null)}
        onDone={(message) => { setAction(null); done(message); }}
        onNewBill={(item) => { setAction(null); newBill(item); }}
      />
      <BillFormModal
        isOpen={Boolean(bill)}
        prefill={bill?.prefill}
        onClose={() => setBill(null)}
        onSaved={(saved) => {
          const buyId = bill?.buyId;
          done(saved.status === 'draft' ? 'Draft bill saved. Stock is added when you finish it.' : `Bill ${saved.invoiceNumber} saved and stock added.`);
          if (buyId && saved.status !== 'draft') void inventoryApi.removeFromBuyList(buyId).catch(() => undefined).then(loadBuyList);
        }}
      />
      <TidyCategoriesModal isOpen={dialog === 'categories'} onClose={() => setDialog(null)} onDone={(m) => { done(m); setVersion((v) => v + 1); }} />
      <DuplicatesModal isOpen={dialog === 'duplicates'} onClose={() => setDialog(null)} onDone={(m) => { done(m); setVersion((v) => v + 1); }} />
      <CheckListModal isOpen={dialog === 'check'} onClose={() => setDialog(null)} onDone={(m) => { done(m); void loadBuyList(); }} />
      <ListUploadModal
        isOpen={dialog === 'list'} canMake={makes} start={tab === 'products' ? 'product' : undefined} onClose={() => setDialog(null)} onFullSheet={() => setDialog('import')}
        onDone={(message, kind) => { done(message); if (kind === 'product' && tab !== 'products') set({ tab: 'products', ...clear }); }}
      />
      <ItemImportModal onSimple={() => setDialog('list')} isOpen={dialog === 'import'} onClose={() => setDialog(null)} onDone={done} onProject={() => { setDialog(null); set({ tab: 'projects', open: '' }); }} />
      <WarehousesModal isOpen={dialog === 'warehouses'} warehouses={lists.warehouses} onClose={() => setDialog(null)} onSaved={done} />
      <StockCheckModal isOpen={dialog === 'checks'} onClose={() => setDialog(null)} onChanged={() => setVersion((v) => v + 1)} />
      <BulkItemsModal isOpen={dialog === 'bulk'} ids={selected} lists={lists} onClose={() => setDialog(null)} onSaved={(m) => { setSelected([]); done(m); }} />
    </div>
  );
}
