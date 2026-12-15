/** Upload or paste a list as people have it. No codes and no prices: names, and quantities when there are any. */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, Scissors, Upload, X } from 'lucide-react';
import { inventoryApi } from '../../services/api';
import { SheetColumns, cellsFromFile, cellsFromText, findColumns, rowsFrom, splitName } from '../../utils/partsSheet';
import { AccessibleModal } from '../common/AccessibleModal';
import { TypeOption, TypeSelect } from '../common/TypeSelect';
import { ErrorNote, control, countOf, mainBtn, plainBtn, serverMessage } from './inventoryUi';
import { soft, useItemChoices } from './PartLines';

type ListKind = 'materials' | 'product';
interface Line {
  key: number;
  skuId: string;
  text: string;
  category: string;
  quantity: string;
  unit: string;
}
interface Props {
  isOpen: boolean;
  /** False for a company that makes nothing: then there is nothing to ask */
  canMake: boolean;
  start?: ListKind;
  onClose: () => void;
  onDone: (message: string, kind: ListKind) => void;
  /** The sheet with codes, prices and GST */
  onFullSheet?: () => void;
}

let last = 0;
const plain = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
const badQuantity = (q: string, kind: ListKind) => q.trim() !== '' && (!(Number(q) >= 0) || (kind === 'product' && !(Number(q) > 0)) || !/^\d*(\.\d{1,4})?$/.test(q.trim()));
const grid = 'grid grid-cols-[minmax(0,1fr)_84px_32px] items-start gap-2 sm:grid-cols-[minmax(0,1fr)_110px_auto]';

const Row = React.memo(function Row({ l, n, kind, options, isNew, change, remove, split }: {
  l: Line; n: number; kind: ListKind; options: TypeOption[]; isNew: boolean;
  change: (key: number, patch: Partial<Line>) => void; remove: (key: number) => void; split: (key: number) => void;
}) {
  const wrong = badQuantity(l.quantity, kind);
  return (
    <li className={grid}>
      <div className="min-w-0">
        <TypeSelect options={options} value={l.skuId} onChange={(skuId) => change(l.key, { skuId, ...(skuId ? { text: '' } : {}) })} text={l.text} onText={(text) => change(l.key, { text, skuId: '' })} label={`Item ${n}`} placeholder="Type or pick" maxLength={150} className={`${control} w-full`} />
        <span className={`mt-0.5 flex flex-wrap gap-x-3 text-xs ${soft}`}>
          {isNew ? 'New, will be added' : l.skuId || l.text ? 'Already in your inventory' : ''}
          {!l.skuId && splitName(l.text) && <button type="button" onClick={() => split(l.key)} className="inline-flex items-center gap-1 font-semibold text-crm-blue hover:underline"><Scissors size={11} aria-hidden="true" /> Make two items</button>}
        </span>
      </div>
      <input type="text" inputMode="decimal" aria-label={`Quantity, item ${n}`} aria-invalid={wrong || undefined} placeholder={kind === 'product' ? '1' : '-'} value={l.quantity} onChange={(e) => change(l.key, { quantity: e.target.value })} className={`${control} w-full text-right tabular-nums ${wrong ? '!border-red-500' : ''}`} />
      <button type="button" onClick={() => remove(l.key)} aria-label={`Remove item ${n}`} className="flex h-9 w-8 items-center justify-center text-slate-600 hover:text-red-600 dark:text-slate-300"><X size={16} /></button>
    </li>
  );
});

export function ListUploadModal({ isOpen, canMake, start, onClose, onDone, onFullSheet }: Props) {
  const { items, error: loadError } = useItemChoices(isOpen);
  const [kind, setKind] = useState<ListKind | null>(null);
  const [productId, setProductId] = useState('');
  const [productName, setProductName] = useState('');
  const [pasted, setPasted] = useState('');
  const [cells, setCells] = useState<string[][]>([]);
  const [columns, setColumns] = useState<SheetColumns | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [source, setSource] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setKind(canMake ? start || null : 'materials');
    setProductId('');
    setProductName('');
    setPasted('');
    setCells([]);
    setColumns(null);
    setLines([]);
    setSource('');
    setError(null);
    setSaving(false);
  }, [isOpen, canMake, start]);

  const options = useMemo(() => (items || []).filter((i) => kind !== 'product' || !i.isProduct).map((i) => ({ value: i.id, label: i.name, hint: i.skuCode })), [items, kind]);
  const names = useMemo(() => new Set((items || []).flatMap((i) => [plain(i.name), plain(i.skuCode)])), [items]);
  const products = useMemo(() => (items || []).filter((i) => i.isProduct).map((i) => ({ value: i.id, label: i.name, hint: i.skuCode })), [items]);

  const show = (all: string[][], c: SheetColumns) => {
    setColumns(c);
    setLines(rowsFrom(all, c).map((r) => ({ key: ++last, skuId: '', text: r.name, category: r.category, quantity: r.quantity, unit: r.unit })));
  };
  const take = (all: string[][], from: string) => {
    setError(null);
    const c = findColumns(all);
    if (c.name < 0 || !rowsFrom(all, c).length) return setError('No rows with names were found. The list needs one column with the name of each item.');
    if (all.length > 1020) return setError('One list can have 1000 rows at most. Please split it.');
    setCells(all);
    setSource(from);
    show(all, c);
  };
  const readFile = async (file?: File) => {
    if (!file) return;
    try {
      take(await cellsFromFile(file), file.name);
    } catch {
      setError('This file could not be read. Choose an Excel or CSV file, or copy the rows and paste them here.');
    }
  };

  const change = useCallback((key: number, patch: Partial<Line>) => setLines((all) => all.map((l) => (l.key === key ? { ...l, ...patch } : l))), []);
  const remove = useCallback((key: number) => setLines((all) => all.filter((l) => l.key !== key)), []);
  const split = useCallback(
    (key: number) =>
      setLines((all) =>
        all.flatMap((l) => {
          const two = l.key === key ? splitName(l.text) : null;
          return two ? [{ ...l, text: two[0] }, { ...l, key: ++last, text: two[1], category: '' }] : [l];
        }),
      ),
    [],
  );

  if (!isOpen) return null;
  const isNew = (l: Line) => !l.skuId && Boolean(l.text.trim()) && !names.has(plain(l.text));
  const used = lines.filter((l) => l.skuId || l.text.trim());
  const fresh = new Set(used.filter(isNew).map((l) => plain(l.text))).size;
  const existing = products.find((p) => p.value === productId);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!kind) return setError('Choose what this list is.');
    if (kind === 'product' && !productId && !productName.trim()) return setError('Enter the product these parts make.');
    if (!used.length) return setError('The list is empty.');
    const wrong = used.filter((l) => badQuantity(l.quantity, kind));
    if (wrong.length) return setError(`Correct the quantity of ${wrong.slice(0, 5).map((l) => items?.find((i) => i.id === l.skuId)?.name || l.text).join(', ')}.`);
    const short = used.find((l) => !l.skuId && l.text.trim().length < 2);
    if (short) return setError(`"${short.text.trim()}" is too short for a name.`);
    setSaving(true);
    setError(null);
    try {
      const { data } = await inventoryApi.savePartsList({
        kind,
        ...(kind === 'product' ? (productId ? { productId } : { productName: productName.trim() }) : {}),
        rows: used.map((l) => ({
          ...(l.skuId ? { skuId: l.skuId } : { name: l.text.trim() }),
          category: l.category || undefined,
          unit: l.unit || undefined,
          quantity: l.quantity.trim() !== '' ? Number(l.quantity) : kind === 'product' ? 1 : undefined,
        })),
      });
      const news = data.added ? `, ${countOf(data.added, 'new item')} added` : '';
      onDone(kind === 'product' ? `${data.name} saved with ${countOf(data.items, 'material')}${news}.` : `${countOf(data.items, 'material')} saved${news}.`, kind);
      onClose();
    } catch (err) {
      setError(serverMessage(err, 'The list could not be saved.'));
      setSaving(false);
    }
  };

  const choice = (value: ListKind, title: string, text: string) => (
    <button
      type="button" role="radio" aria-checked={kind === value} onClick={() => { setKind(value); setError(null); }}
      className={`rounded-xl border p-3 text-left ${kind === value ? 'border-crm-blue ring-1 ring-crm-blue' : 'border-slate-300 hover:border-slate-400 dark:border-[#2A3042]'}`}
    >
      <span className="block font-bold text-slate-900 dark:text-white">{title}</span>
      <span className={`block text-sm ${soft}`}>{text}</span>
    </button>
  );
  const pick = (key: 'name' | 'detail' | 'quantity', label: string) => (
    <label className="block text-sm font-semibold text-slate-800 dark:text-slate-200">
      {label}
      <select value={columns![key]} onChange={(e) => show(cells, { ...columns!, [key]: Number(e.target.value) })} className={`${control} mt-1 w-full font-normal`}>
        {key !== 'name' && <option value={-1}>Not in this list</option>}
        {columns!.labels.map((c, i) => <option key={i} value={i}>{c}</option>)}
      </select>
    </label>
  );

  return (
    <AccessibleModal isOpen onClose={onClose} isDirty={lines.length > 0 || Boolean(productName)} title="Upload a list" icon={<Upload size={20} />} maxWidth="max-w-3xl">
      <form onSubmit={save} noValidate className="space-y-4 p-4 sm:p-5">
        {canMake && (
          <div role="radiogroup" aria-label="What is this list?">
            <p className="mb-2 font-bold text-slate-900 dark:text-white">What is this list?</p>
            <div className="grid gap-3 sm:grid-cols-2">
              {choice('materials', 'Materials we keep', 'They are added to your stock.')}
              {choice('product', 'Parts of one product', 'What you need to make one piece.')}
            </div>
          </div>
        )}

        {kind === 'product' && (
          <div>
            <label htmlFor="list-product" className="mb-1 block text-sm font-semibold text-slate-800 dark:text-slate-200">Product name</label>
            <TypeSelect id="list-product" options={products} value={productId} onChange={setProductId} text={productName} onText={(t) => { setProductName(t); setProductId(''); }} placeholder="For example Control board" maxLength={150} className={`${control} w-full`} />
            {existing && <p className="mt-1 text-sm font-semibold text-amber-800 dark:text-amber-300">{existing.label} has a parts list already. This list takes its place.</p>}
          </div>
        )}

        {kind && !lines.length && (
          <div className="space-y-3">
            <label className={`${mainBtn} cursor-pointer focus-within:ring-2 focus-within:ring-crm-blue`}>
              <Upload size={15} aria-hidden="true" /> Choose Excel or CSV file
              <input type="file" accept=".xlsx,.xls,.csv" className="sr-only" onChange={(e) => { void readFile(e.target.files?.[0]); e.target.value = ''; }} />
            </label>
            <div>
              <label htmlFor="list-paste" className="mb-1 block text-sm font-semibold text-slate-800 dark:text-slate-200">Or copy the rows in Excel and paste them here</label>
              <textarea id="list-paste" rows={6} value={pasted} onChange={(e) => setPasted(e.target.value)} placeholder={'SL.NO\tCOMP NAME\tValue\n1\tDIODE\t4007'} className={`${control} w-full font-mono`} />
              <button type="button" disabled={!pasted.trim()} onClick={() => take(cellsFromText(pasted), 'your pasted rows')} className={`${plainBtn} mt-2`}>Read these rows</button>
            </div>
            <p className={`text-sm ${soft}`}>
              Your own headings are fine. Codes and prices are not needed.
              {onFullSheet && <> Do you have codes, prices and GST? <button type="button" onClick={onFullSheet} className="font-semibold text-crm-blue hover:underline">Use the full sheet</button></>}
            </p>
          </div>
        )}

        {kind && columns && lines.length > 0 && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p role="status" className="text-sm font-semibold text-slate-900 dark:text-slate-100">{countOf(used.length, 'row')} from {source}. {fresh ? `${fresh} new` : 'All are in your inventory'}.</p>
              <button type="button" onClick={() => { setLines([]); setColumns(null); setCells([]); }} className="text-sm font-semibold text-crm-blue hover:underline">Use another list</button>
            </div>
            <details className="rounded-lg border border-slate-200 px-3 py-2 dark:border-[#2A3042]">
              <summary className="cursor-pointer text-sm font-semibold text-crm-blue">Not right? Choose the columns</summary>
              <div className="mt-2 grid gap-3 sm:grid-cols-3">{pick('name', 'Name')}{pick('detail', 'Second part of the name')}{pick('quantity', 'Quantity')}</div>
              <p className={`mt-2 text-xs ${soft}`}>Choosing a column reads the list again. Changes you made below are lost.</p>
            </details>
            <div className={`${grid} text-xs font-bold text-slate-700 dark:text-slate-300`}>
              <span>Item</span>
              <span className="text-right">{kind === 'product' ? 'For one' : 'In stock now'}</span>
              <span className="w-8" />
            </div>
            <ul className="space-y-2">
              {lines.map((l, i) => <Row key={l.key} l={l} n={i + 1} kind={kind} options={options} isNew={isNew(l)} change={change} remove={remove} split={split} />)}
            </ul>
            <button type="button" onClick={() => setLines((all) => [...all, { key: ++last, skuId: '', text: '', category: '', quantity: '', unit: '' }])} className={plainBtn}><Plus size={15} aria-hidden="true" /> Add a row</button>
            <p className={`text-sm ${soft}`}>{kind === 'product' ? 'An empty quantity means 1.' : 'An empty quantity adds the item and leaves its stock as it is.'}</p>
          </>
        )}

        <ErrorNote>{error || loadError}</ErrorNote>
        <div className="flex justify-end gap-2 border-t border-slate-200 pt-4 dark:border-[#2A3042]">
          <button type="button" onClick={onClose} className={plainBtn}>Cancel</button>
          <button type="submit" disabled={saving || !lines.length || !items} className={mainBtn}>{saving ? 'Saving' : 'Save the list'}</button>
        </div>
      </form>
    </AccessibleModal>
  );
}
