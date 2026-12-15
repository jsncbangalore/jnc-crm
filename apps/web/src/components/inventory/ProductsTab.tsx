/** Products tab: items made from other items. Shows how many can be made now, and makes them. */
import React, { useCallback, useEffect, useState } from 'react';
import { Boxes, Hammer, Pencil, Plus } from 'lucide-react';
import { AccessibleModal } from '../common/AccessibleModal';
import { inventoryApi } from '../../services/api';
import { inr } from '../../utils/billTotals';
import { Empty, ErrorNote, Field, Loading, Photo, Warehouse, control, countOf, mainBtn, num, plainBtn, serverMessage, withStockConfirm } from './inventoryUi';
import { ItemChoice, ItemPicker, Line, PartLines, readLines, soft, useItemChoices } from './PartLines';

export interface Product {
  id: string;
  skuCode: string;
  name: string;
  category: string;
  unit: string;
  photo: string | null;
  unitPrice: number;
  onHand: number;
  canMake: number | null;
  cost: number | null;
  parts: { skuId: string; skuCode: string; name: string; unit: string; isService: boolean; deleted: boolean; quantity: number; free: number | null; onHand: number | null; cost: number | null }[];
}

const Figure = ({ label, children, strong }: { label: string; children: React.ReactNode; strong?: boolean }) => (
  <div>
    <dt className={`text-xs ${soft}`}>{label}</dt>
    <dd className={`tabular-nums ${strong ? 'text-lg font-black' : 'font-semibold'}`}>{children}</dd>
  </div>
);

interface TabProps {
  canManage: boolean;
  warehouses: Warehouse[];
  version: number;
  onOpen: (id: string) => void;
  onChanged: (message: string) => void;
  /** Opens the parts list form: an item id, or '' to choose the item there */
  onEdit: (id: string) => void;
  /** No prices */
  simple?: boolean;
  onUpload?: () => void;
}

export function ProductsTab({ canManage, warehouses, version, onOpen, onChanged, onEdit, simple, onUpload }: TabProps) {
  const [rows, setRows] = useState<Product[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [make, setMake] = useState<Product | null>(null);

  const load = useCallback(async () => {
    try {
      setRows((await inventoryApi.getProductLists()).data);
      setError(null);
    } catch (err) {
      setError(serverMessage(err, 'The products could not be loaded.'));
    }
  }, []);
  useEffect(() => void load(), [load, version]);

  if (!rows) return error ? <ErrorNote>{error}</ErrorNote> : <Loading label="Loading products..." />;
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const found = rows.filter((p) => words.every((w) => [p.name, p.skuCode, ...p.parts.map((x) => x.name)].join(' ').toLowerCase().includes(w)));

  return (
    <div className="space-y-3">
      <ErrorNote>{error}</ErrorNote>
      {rows.length > 0 && (
        <div className="flex flex-wrap gap-2">
          <input aria-label="Search products" placeholder="Product or part" value={search} onChange={(e) => setSearch(e.target.value)} className={`${control} min-w-52 flex-1`} />
          {canManage && onUpload && <button type="button" onClick={onUpload} className={plainBtn}>Upload a parts list</button>}
          {canManage && <button type="button" onClick={() => onEdit('')} className={mainBtn}><Plus size={15} aria-hidden="true" /> New product</button>}
        </div>
      )}
      {!rows.length ? (
        <Empty title="No products yet" text="A product is an item you make from other items, such as an 8 camera kit. Add its parts list once, then make it with one click.">
          {canManage && <button type="button" onClick={() => onEdit('')} className={mainBtn}>New product</button>}
          {canManage && onUpload && <button type="button" onClick={onUpload} className={plainBtn}>Upload a parts list</button>}
        </Empty>
      ) : !found.length ? (
        <Empty title="No products match" />
      ) : (
        <ul className="space-y-3">
          {found.map((p) => (
            <li key={p.id} className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-900 dark:border-[#2A3042] dark:bg-[#141722] dark:text-slate-100">
              <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
                <div className="flex min-w-0 flex-1 basis-60 items-center gap-3">
                  <Photo src={p.photo} size={44} />
                  <div className="min-w-0">
                    <button type="button" onClick={() => onOpen(p.id)} className="break-words text-left text-base font-bold hover:text-crm-blue hover:underline">{p.name}</button>
                    <p className={`text-xs ${soft}`}>{p.skuCode}</p>
                  </div>
                </div>
                <dl className="flex flex-wrap items-end gap-x-6 gap-y-2">
                  <Figure label="Can make now" strong><span className={p.canMake === 0 ? 'text-red-700 dark:text-red-300' : ''}>{p.canMake === null ? 'No limit' : num(p.canMake)}</span></Figure>
                  <Figure label="In stock">{num(p.onHand)} {p.unit}</Figure>
                  {p.cost !== null && !simple && <Figure label="Cost of parts">{inr(p.cost)}</Figure>}
                  {!simple && <Figure label="Selling price">{inr(p.unitPrice)}</Figure>}
                </dl>
                {canManage && (
                  <div className="flex gap-2">
                    <button type="button" onClick={() => setMake(p)} className={plainBtn}><Hammer size={14} aria-hidden="true" /> Make</button>
                    <button type="button" onClick={() => onEdit(p.id)} aria-label={`Change the parts of ${p.name}`} className={plainBtn}><Pencil size={14} aria-hidden="true" /> Parts</button>
                  </div>
                )}
              </div>
              <details className="mt-3">
                <summary className="cursor-pointer font-semibold text-crm-blue">{countOf(p.parts.length, 'part')} in one {p.unit === 'Nos' || p.unit === 'Pcs' ? 'piece' : p.unit.toLowerCase()}</summary>
                <ul className="mt-2 divide-y divide-slate-100 dark:divide-[#2A3042]">
                  {p.parts.map((x) => (
                    <li key={x.skuId} className="flex flex-wrap justify-between gap-x-4 py-1.5">
                      <span className="min-w-0 break-words">{num(x.quantity)} {x.unit} · <button type="button" onClick={() => onOpen(x.skuId)} disabled={x.deleted} className="text-left enabled:hover:text-crm-blue enabled:hover:underline">{x.name}</button>{x.deleted && <span className="font-semibold text-red-700 dark:text-red-300"> (deleted)</span>}</span>
                      <span className={`tabular-nums ${x.free !== null && x.free < x.quantity ? 'font-semibold text-red-700 dark:text-red-300' : soft}`}>
                        {x.free === null ? 'Service' : `${num(x.free)} free`}{x.cost !== null && !simple && ` · ${inr(x.cost)}`}
                      </span>
                    </li>
                  ))}
                </ul>
              </details>
            </li>
          ))}
        </ul>
      )}
      <MakeModal
        product={make}
        warehouses={warehouses}
        onClose={() => setMake(null)}
        onDone={(message) => {
          setMake(null);
          onChanged(message);
        }}
      />
    </div>
  );
}

function MakeModal({ product, warehouses, onClose, onDone }: { product: Product | null; warehouses: Warehouse[]; onClose: () => void; onDone: (message: string) => void }) {
  const [apart, setApart] = useState(false);
  const [quantity, setQuantity] = useState('1');
  const [warehouseId, setWarehouseId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setApart(false);
    setQuantity('1');
    setWarehouseId('');
    setError(null);
    setSaving(false);
  }, [product]);

  if (!product) return null;
  const n = Number(quantity) || 0;
  const goods = product.parts.filter((p) => !p.isService);
  const missing = goods.filter((p) => !p.deleted && p.quantity * n > (p.free || 0)).map((p) => ({ skuId: p.skuId, quantity: Math.round((p.quantity * n - (p.free || 0)) * 10000) / 10000 }));
  const buy = async () => {
    setSaving(true);
    setError(null);
    try {
      await inventoryApi.addToBuyList(missing);
      return onDone(`${countOf(missing.length, 'missing item')} for ${num(n)} x ${product.name} put on the buying list.`);
    } catch (err) {
      setError(serverMessage(err, 'The buying list could not be changed.'));
    }
    setSaving(false);
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!(n > 0)) return setError('Enter a quantity more than zero.');
    setSaving(true);
    setError(null);
    try {
      const res = await withStockConfirm((extra) => inventoryApi.makeProduct(product.id, { quantity: n, takeApart: apart, ...(warehouseId ? { warehouseId } : {}), ...extra }));
      if (res) return onDone(apart ? `${num(n)} x ${product.name} taken apart. The parts are back in stock.` : `${num(n)} x ${product.name} made and added to stock.`);
    } catch (err) {
      setError(serverMessage(err, 'The stock could not be changed.'));
    }
    setSaving(false);
  };

  return (
    <AccessibleModal isOpen onClose={onClose} title={apart ? 'Take apart' : 'Make'} subtitle={product.name} icon={<Hammer size={20} className="text-crm-blue" />} maxWidth="max-w-lg">
      <form onSubmit={save} noValidate className="space-y-4 p-4 sm:p-5">
        <ErrorNote>{error}</ErrorNote>
        <div className="flex gap-2" role="radiogroup" aria-label="What to do">
          {([['Make', false], ['Take apart', true]] as const).map(([label, value]) => (
            <button key={label} type="button" role="radio" aria-checked={apart === value} onClick={() => setApart(value)} className={`${plainBtn} ${apart === value ? 'border-crm-blue ring-1 ring-crm-blue dark:border-crm-blue' : ''}`}>{label}</button>
          ))}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={`How many (${product.unit})`} hint={apart ? `${num(product.onHand)} in stock` : product.canMake === null ? undefined : `${num(product.canMake)} can be made from free stock`}>
            <input type="number" min="0" step="any" inputMode="decimal" value={quantity} onChange={(e) => setQuantity(e.target.value)} className={`${control} w-full`} />
          </Field>
          {warehouses.length > 1 && (
            <Field label="Warehouse">
              <select value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)} className={`${control} w-full`}>
                <option value="">Wherever there is stock</option>
                {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
              </select>
            </Field>
          )}
        </div>
        {goods.length > 0 && (
          <div>
            <h3 className="mb-1 text-sm font-bold text-slate-900 dark:text-white">{apart ? 'Goes back into stock' : 'Goes out of stock'}</h3>
            <ul className="max-h-56 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200 text-sm text-slate-900 dark:divide-[#2A3042] dark:border-[#2A3042] dark:text-slate-100">
              {goods.map((p) => {
                const need = p.quantity * n;
                const short = !apart && need > (p.free || 0);
                return (
                  <li key={p.skuId} className="flex justify-between gap-3 px-3 py-2">
                    <span className="min-w-0 break-words">{p.name}</span>
                    <span className="whitespace-nowrap text-right tabular-nums">
                      <b>{num(need)}</b> {p.unit}
                      {!apart && <span className={`block text-xs ${short ? 'font-semibold text-red-700 dark:text-red-300' : soft}`}>{num(p.free || 0)} free{short && `, ${num(Math.round((need - (p.free || 0)) * 10000) / 10000)} missing`}</span>}
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
        {!apart && product.canMake !== null && n > product.canMake && (
          <p className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200">
            Free stock is enough for {num(product.canMake)}. The rest uses goods set aside for projects or reserved for orders, if there are any.
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2 border-t border-slate-200 pt-4 dark:border-[#2A3042]">
          {!apart && missing.length > 0 && <button type="button" disabled={saving} onClick={() => void buy()} className={`${plainBtn} sm:mr-auto`}>Put missing on buying list</button>}
          <button type="button" onClick={onClose} className={plainBtn}>Cancel</button>
          <button type="submit" disabled={saving} className={mainBtn}>{saving ? 'Saving' : apart ? 'Take apart' : 'Made'}</button>
        </div>
      </form>
    </AccessibleModal>
  );
}

interface PartsProps {
  /** null = closed, '' = the item is chosen in the form */
  itemId: string | null;
  onClose: () => void;
  onSaved: (message: string) => void;
  onNewItem: () => void;
}

export function ProductPartsModal({ itemId, onClose, onSaved, onNewItem }: PartsProps) {
  const open = itemId !== null;
  const { items, error: loadError, add } = useItemChoices(open);
  const [product, setProduct] = useState('');
  const [lines, setLines] = useState<Line[]>([]);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    if (itemId === null) return;
    setProduct(itemId);
    setLines([]);
    setError(null);
    setSaving(false);
    setDirty(false);
    setReady(!itemId);
    if (!itemId) return;
    let live = true;
    inventoryApi
      .getProductLists()
      .then((r) => {
        if (!live) return;
        const there = (r.data as Product[]).find((p) => p.id === itemId);
        setLines((there?.parts || []).filter((p) => !p.deleted).map((p) => ({ skuId: p.skuId, quantity: String(p.quantity) })));
        setReady(true);
      })
      .catch((err) => live && setError(serverMessage(err, 'The parts list could not be loaded.')));
    return () => {
      live = false;
    };
  }, [itemId]);

  if (!open) return null;
  const chosen: ItemChoice | undefined = items?.find((i) => i.id === product);
  const wasProduct = Boolean(chosen?.isProduct);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const read = readLines(lines);
    if (!product) return setError('Choose the item you make.');
    if (!lines.length && !wasProduct) return setError('Add at least one part.');
    if (read.problem) return setError(read.problem);
    setSaving(true);
    setError(null);
    try {
      await inventoryApi.saveProductParts(product, read.lines);
      onSaved(lines.length ? `Parts list of ${chosen?.name || 'the product'} saved.` : `${chosen?.name} is a normal item again.`);
      onClose();
    } catch (err) {
      setError(serverMessage(err, 'The parts list could not be saved.'));
      setSaving(false);
    }
  };

  return (
    <AccessibleModal isOpen onClose={onClose} isDirty={dirty} title={itemId ? 'Parts list' : 'New product'} subtitle={itemId ? chosen?.name : undefined} icon={<Boxes size={20} className="text-crm-blue" />}>
      <form onSubmit={save} noValidate className="space-y-4 p-4 sm:p-5">
        <ErrorNote>{error || loadError}</ErrorNote>
        {!itemId && (
          <div>
            <p className="mb-1 text-sm font-semibold text-slate-800 dark:text-slate-200">What do you make?</p>
            {chosen ? (
              <p className="flex flex-wrap items-center gap-3 text-sm text-slate-900 dark:text-slate-100">
                <span><b>{chosen.name}</b> <span className={soft}>{chosen.skuCode}</span></span>
                <button type="button" onClick={() => setProduct('')} className="font-semibold text-crm-blue hover:underline">Change</button>
              </p>
            ) : (
              <>
                <ItemPicker items={items && items.filter((i) => !i.isService && !i.isProduct)} all={items} goods label="Item you make" onPick={(i) => { setProduct(i.id); setLines((l) => l.filter((x) => x.skuId !== i.id)); setDirty(true); }} onNew={(i) => { add(i); setProduct(i.id); setDirty(true); }} />
                <button type="button" onClick={onNewItem} className="mt-2 text-sm font-semibold text-crm-blue hover:underline">Add it with all details (photo, price, stock)</button>
              </>
            )}
          </div>
        )}
        <div>
          <p className="mb-1 text-sm font-semibold text-slate-800 dark:text-slate-200">Parts for one {chosen && !['Nos', 'Pcs'].includes(chosen.unit) ? chosen.unit.toLowerCase() : 'piece'}</p>
          {ready ? (
            <PartLines items={items && items.filter((i) => i.id !== product && !i.isProduct)} all={items} onNew={add} lines={lines} onChange={(l) => { setLines(l); setDirty(true); }} label="Add a part" />
          ) : (
            !error && <p className={`text-sm ${soft}`}>Loading the parts</p>
          )}
          {wasProduct && !lines.length && ready && <p className={`mt-2 text-sm ${soft}`}>Saving an empty list makes this a normal item again. Its stock stays.</p>}
        </div>
        <div className="flex justify-end gap-2 border-t border-slate-200 pt-4 dark:border-[#2A3042]">
          <button type="button" onClick={onClose} className={plainBtn}>Cancel</button>
          <button type="submit" disabled={saving || !ready || !items} className={mainBtn}>{saving ? 'Saving' : 'Save'}</button>
        </div>
      </form>
    </AccessibleModal>
  );
}
