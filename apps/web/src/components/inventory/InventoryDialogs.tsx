/** Smaller dialogs of the Inventory page: warehouses, numbers to check, and changing many items at once. */
import React, { useEffect, useState } from 'react';
import { ClipboardCheck, Layers, Warehouse as WarehouseIcon } from 'lucide-react';
import { AccessibleModal } from '../common/AccessibleModal';
import { inventoryApi } from '../../services/api';
import { ErrorNote, Field, InventoryLists, Loading, Warehouse, control, countOf, mainBtn, num, plainBtn, serverMessage } from './inventoryUi';

export function WarehousesModal({ isOpen, warehouses, onClose, onSaved }: { isOpen: boolean; warehouses: Warehouse[]; onClose: () => void; onSaved: (message: string) => void }) {
  const [editing, setEditing] = useState<string | null>(null); // id, or 'new'
  const [f, setF] = useState({ name: '', code: '', city: '', address: '' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (isOpen) setEditing(null);
    setError(null);
  }, [isOpen]);

  const open = (w?: Warehouse) => {
    setError(null);
    setEditing(w?.id || 'new');
    setF({ name: w?.name || '', code: w?.code || '', city: w?.city || '', address: w?.address || '' });
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!f.name.trim()) return setError('Enter the name.');
    setBusy(true);
    setError(null);
    const data = { name: f.name.trim(), city: f.city.trim(), address: f.address.trim() };
    try {
      if (editing === 'new') await inventoryApi.createWarehouse({ ...data, code: f.code.trim() || data.name.toUpperCase().replace(/[^A-Z0-9]+/g, '-').slice(0, 20) });
      else await inventoryApi.updateWarehouse(editing!, data);
      onSaved(`${data.name} saved.`);
      setEditing(null);
    } catch (err) {
      setError(serverMessage(err, 'The warehouse could not be saved.'));
    } finally {
      setBusy(false);
    }
  };

  const input = (k: keyof typeof f, max: number) => <input value={f[k]} maxLength={max} onChange={(e) => setF((p) => ({ ...p, [k]: e.target.value }))} className={`${control} w-full`} />;

  return (
    <AccessibleModal isOpen={isOpen} onClose={onClose} title="Warehouses" icon={<WarehouseIcon size={20} className="text-crm-blue" />} maxWidth="max-w-xl">
      <div className="space-y-4 p-4 sm:p-5">
        <ErrorNote>{error}</ErrorNote>
        <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 text-sm dark:divide-[#2A3042] dark:border-[#2A3042]">
          {warehouses.map((w, n) => (
            <li key={w.id} className="flex items-center justify-between gap-3 px-3 py-2.5">
              <span><b>{w.name}</b>{n === 0 && ' (main)'}<span className="block text-xs text-slate-600 dark:text-slate-400">{[w.code, w.city, w.address].filter(Boolean).join(' · ')}</span></span>
              <button type="button" onClick={() => open(w)} className={plainBtn}>Edit</button>
            </li>
          ))}
          {!warehouses.length && <li className="px-3 py-2.5">No warehouses yet. A main warehouse is made with your first stock.</li>}
        </ul>
        {editing ? (
          <form onSubmit={save} noValidate className="grid gap-4 sm:grid-cols-2">
            <Field label="Name">{input('name', 100)}</Field>
            <Field label="City">{input('city', 100)}</Field>
            {editing === 'new' && <Field label="Short code" hint="Made from the name when empty.">{input('code', 50)}</Field>}
            <Field label="Address" wide>{input('address', 300)}</Field>
            <div className="flex justify-end gap-2 sm:col-span-2">
              <button type="button" onClick={() => setEditing(null)} className={plainBtn}>Cancel</button>
              <button type="submit" disabled={busy} className={mainBtn}>{busy ? 'Saving...' : 'Save'}</button>
            </div>
          </form>
        ) : (
          <button type="button" onClick={() => open()} className={mainBtn}>Add warehouse</button>
        )}
      </div>
    </AccessibleModal>
  );
}

export function StockCheckModal({ isOpen, onClose, onChanged }: { isOpen: boolean; onClose: () => void; onChanged: () => void }) {
  const [rows, setRows] = useState<any[] | null>(null);
  const [other, setOther] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setRows(null);
    setError(null);
    setOther({});
    inventoryApi.getStockChecks().then((r) => setRows(r.data)).catch((err) => setError(serverMessage(err, 'The list could not be loaded.')));
  }, [isOpen]);

  const choose = async (row: any, quantity: number) => {
    if (!Number.isFinite(quantity) || quantity < 0) return setError('Enter the quantity you counted.');
    setBusy(row.id);
    setError(null);
    try {
      await inventoryApi.resolveStockCheck(row.id, quantity);
      setRows((prev) => prev!.filter((r) => r.id !== row.id));
      onChanged();
    } catch (err) {
      setError(serverMessage(err, 'The number could not be saved.'));
    } finally {
      setBusy('');
    }
  };

  return (
    <AccessibleModal isOpen={isOpen} onClose={onClose} title="Numbers to check" icon={<ClipboardCheck size={20} className="text-crm-blue" />} maxWidth="max-w-2xl">
      <div className="space-y-4 p-4 sm:p-5">
        <p className="text-sm text-slate-700 dark:text-slate-300">
          The old version kept two stock numbers for these items and they did not agree. The page now uses the number you saw before. Choose the right one, or type what you count.
        </p>
        <ErrorNote>{error}</ErrorNote>
        {!rows && !error && <Loading label="Loading..." />}
        {rows && !rows.length && <p className="text-sm font-semibold">All numbers are checked.</p>}
        <ul className="space-y-2">
          {rows?.map((r) => (
            <li key={r.id} className="rounded-xl border border-slate-200 p-3 text-sm dark:border-[#2A3042]">
              <p className="font-bold">{r.sku.name} <span className="font-normal text-slate-600 dark:text-slate-400">{r.sku.skuCode} · {num(r.now)} {r.sku.unit} now</span></p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <button type="button" disabled={busy === r.id} onClick={() => void choose(r, r.projectQty)} className={plainBtn}>{num(r.projectQty)} (page)</button>
                <button type="button" disabled={busy === r.id} onClick={() => void choose(r, r.warehouseQty)} className={plainBtn}>{num(r.warehouseQty)} (warehouse)</button>
                <input type="number" min={0} step="any" aria-label={`Counted quantity of ${r.sku.name}`} placeholder="Counted" value={other[r.id] || ''} onChange={(e) => setOther((o) => ({ ...o, [r.id]: e.target.value }))} className={`${control} w-28`} />
                <button type="button" disabled={busy === r.id || !other[r.id]} onClick={() => void choose(r, Number(other[r.id]))} className={plainBtn}>Use counted</button>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </AccessibleModal>
  );
}

export function BulkItemsModal({ isOpen, ids, lists, onClose, onSaved }: { isOpen: boolean; ids: string[]; lists: InventoryLists; onClose: () => void; onSaved: (message: string) => void }) {
  const blank = { category: '', preferredSupplierId: '', taxRate: '', reorderPoint: '', reorderQty: '' };
  const [f, setF] = useState(blank);
  const [suppliers, setSuppliers] = useState(lists.suppliers);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setF(blank);
    setError(null);
    setBusy(false);
    inventoryApi.getBillFormData().then((r) => setSuppliers(r.data.suppliers || [])).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const n = (s: string) => (s === '' ? undefined : Number(s));
    try {
      const { data } = await inventoryApi.bulkItems({
        ids,
        category: f.category.trim() || undefined,
        preferredSupplierId: f.preferredSupplierId || undefined,
        taxRate: n(f.taxRate),
        reorderPoint: n(f.reorderPoint),
        reorderQty: n(f.reorderQty),
      });
      onSaved(`${countOf(data.count, 'item')} changed.`);
      onClose();
    } catch (err) {
      setError(serverMessage(err, 'The items could not be changed.'));
      setBusy(false);
    }
  };

  const set = (k: keyof typeof blank) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF((p) => ({ ...p, [k]: e.target.value }));
  return (
    <AccessibleModal isOpen={isOpen} onClose={onClose} title={`Change ${countOf(ids.length, 'item')}`} subtitle="Empty fields stay as they are" icon={<Layers size={20} className="text-crm-blue" />} maxWidth="max-w-xl">
      <form onSubmit={save} noValidate className="space-y-4 p-4 sm:p-5">
        <ErrorNote>{error}</ErrorNote>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Category"><input list="bulk-categories" maxLength={100} value={f.category} onChange={set('category')} className={`${control} w-full`} /><datalist id="bulk-categories">{lists.categories.map((c) => <option key={c} value={c} />)}</datalist></Field>
          <Field label="Usual supplier"><select value={f.preferredSupplierId} onChange={set('preferredSupplierId')} className={`${control} w-full`}><option value="">No change</option>{suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
          <Field label="GST"><select value={f.taxRate} onChange={set('taxRate')} className={`${control} w-full`}><option value="">No change</option>{[0, 0.25, 3, 5, 12, 18, 28, 40].map((r) => <option key={r} value={r}>{r}%</option>)}</select></Field>
          <Field label="Low stock level"><input type="number" min={0} step={1} value={f.reorderPoint} onChange={set('reorderPoint')} className={`${control} w-full`} /></Field>
          <Field label="Quantity to buy"><input type="number" min={0} step={1} value={f.reorderQty} onChange={set('reorderQty')} className={`${control} w-full`} /></Field>
        </div>
        <div className="flex justify-end gap-2 border-t border-slate-200 pt-4 dark:border-[#2A3042]">
          <button type="button" onClick={onClose} className={plainBtn}>Cancel</button>
          <button type="submit" disabled={busy} className={mainBtn}>{busy ? 'Saving...' : 'Save'}</button>
        </div>
      </form>
    </AccessibleModal>
  );
}
