/** One product of a project: how many to build and the items for one. Typed here, or filled from a three-column Excel sheet. */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, Hammer, Plus, Upload, X } from 'lucide-react';
import { inventoryApi, projectItemsApi } from '../../services/api';
import { AccessibleModal } from '../common/AccessibleModal';
import { TypeOption, TypeSelect } from '../common/TypeSelect';
import { ErrorNote, Loading, control, countOf, mainBtn, num, plainBtn, serverMessage } from './inventoryUi';
import { ItemChoice, soft, useItemChoices } from './PartLines';

export interface ProjectRow {
  id: string;
  name: string;
  customer: { id: string; name: string } | null;
  products: { name: string; quantity: number }[];
  items: number;
}
export interface BuiltProduct {
  name: string;
  count: number;
  items: {
    skuId: string; skuCode: string; name: string; unit: string; isService: boolean; deleted: boolean; note: string | null;
    forOne: number; needed: number; have: number | null; free: number | null; toBuy: number | null; buying: number;
  }[];
}
export interface ProjectDetail {
  id: string;
  name: string;
  archived: boolean;
  customer: { id: string; name: string } | null;
  products: BuiltProduct[];
}

// ─── Excel ─────────────────────────────────────────────────────────────────

const HEADINGS = ['Item', 'Quantity for 1 product', 'Note (optional)'];
interface SheetRow {
  item: string;
  code?: string;
  quantity: string | number;
  note: string;
}
const plain = (s: unknown) => String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');

/** Writes the short sheet. A second page lists the inventory, so names can be copied instead of typed. */
export async function writeSheet(name: string, rows: SheetRow[], inventory?: ItemChoice[]) {
  const XLSX = await import('xlsx');
  const book = XLSX.utils.book_new();
  const names = new Map<string, number>();
  for (const r of rows) names.set(plain(r.item), (names.get(plain(r.item)) || 0) + 1);
  // Two items with one name: the code says which one it is
  const sheet = XLSX.utils.aoa_to_sheet([HEADINGS, ...rows.map((r) => [names.get(plain(r.item))! > 1 && r.code ? r.code : r.item, r.quantity, r.note])]);
  sheet['!cols'] = [{ wch: 45 }, { wch: 24 }, { wch: 30 }];
  XLSX.utils.book_append_sheet(book, sheet, 'Items');
  if (inventory?.length) {
    const all = XLSX.utils.aoa_to_sheet([['Name in inventory (copy it to the Items page)', 'Item code', 'Unit'], ...inventory.map((i) => [i.name, i.skuCode, i.unit])]);
    all['!cols'] = [{ wch: 48 }, { wch: 22 }, { wch: 10 }];
    XLSX.utils.book_append_sheet(book, all, 'Your inventory');
  }
  XLSX.writeFile(book, `${name.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'project-items'}.xlsx`);
}

function headOf(cell: unknown): keyof SheetRow | undefined {
  const h = plain(cell).replace(/\(.*?\)/g, '').replace(/[^a-z]/g, '');
  if (['itemcode', 'code', 'sku', 'skucode', 'partnumber', 'partno'].includes(h)) return 'code';
  if (['item', 'items', 'itemname', 'name', 'component', 'componentname', 'part', 'partname', 'partvalue', 'description', 'material'].includes(h)) return 'item';
  if (/^(quantity|qty)/.test(h)) return 'quantity';
  if (['note', 'notes', 'remark', 'remarks'].includes(h)) return 'note';
}

async function readFile(file: File): Promise<SheetRow[] | null> {
  const XLSX = await import('xlsx');
  const book = XLSX.read(await file.arrayBuffer(), { type: 'array' });
  for (const name of book.SheetNames) {
    const cells = XLSX.utils.sheet_to_json(book.Sheets[name], { header: 1, defval: '' }) as any[][];
    const at = cells.findIndex((r) => {
      const heads = r.map(headOf);
      return heads.includes('quantity') && (heads.includes('item') || heads.includes('code'));
    });
    if (at < 0) continue;
    const heads = cells[at].map(headOf);
    const cell = (r: any[], k: keyof SheetRow) => (heads.includes(k) ? String(r[heads.indexOf(k)] ?? '').trim() : '');
    return cells
      .slice(at + 1)
      .map((r) => ({ item: cell(r, 'item'), code: cell(r, 'code'), quantity: cell(r, 'quantity').replace(/,/g, ''), note: cell(r, 'note') }))
      .filter((r) => r.item || r.code || r.quantity);
  }
  return null;
}

// ─── Form ──────────────────────────────────────────────────────────────────

interface FormLine {
  key: number;
  skuId: string;
  text: string;
  quantity: string;
  note: string;
}
let last = 0;
const line = (l: Partial<FormLine> = {}): FormLine => ({ skuId: '', text: '', quantity: '', note: '', ...l, key: ++last });
const isBlank = (l: FormLine) => !l.skuId && !l.text.trim() && !l.quantity.trim() && !l.note.trim();
const badQuantity = (q: string) => !(Number(q) > 0) || Math.abs(Number(q) * 10000 - Math.round(Number(q) * 10000)) > 1e-6;
const grid = 'grid grid-cols-[minmax(0,1fr)_96px_32px] items-start gap-2 sm:grid-cols-[minmax(0,1fr)_110px_90px_minmax(0,180px)_32px]';

/** One row. Remembered, so typing in one row does not draw a long list again. */
const Row = React.memo(function Row({ l, n, count, options, unit, isNew, wrong, change, remove }: {
  l: FormLine; n: number; count: number; options: TypeOption[]; unit: string; isNew: boolean; wrong: boolean;
  change: (key: number, patch: Partial<FormLine>) => void; remove: (key: number) => void;
}) {
  return (
    <li className={grid}>
      <div className="min-w-0">
        <TypeSelect options={options} value={l.skuId} onChange={(skuId) => change(l.key, { skuId, ...(skuId ? { text: '' } : {}) })} text={l.text} onText={(text) => change(l.key, { text, skuId: '' })} label={`Item ${n}`} placeholder="Type or pick an item" maxLength={200} className={`${control} w-full`} />
        {isNew && <span className="mt-0.5 block text-xs font-semibold text-amber-800 dark:text-amber-300">New item</span>}
      </div>
      <div>
        <input type="text" inputMode="decimal" aria-label={`Quantity for 1, item ${n}`} aria-invalid={wrong || undefined} value={l.quantity} onChange={(e) => change(l.key, { quantity: e.target.value })} className={`${control} w-full text-right tabular-nums ${wrong ? '!border-red-500' : ''}`} />
        <span className={`mt-0.5 block text-right text-xs tabular-nums sm:hidden ${soft}`}>{Number(l.quantity) > 0 && count > 0 ? `Total ${num(Number(l.quantity) * count)} ${unit}` : ''}</span>
      </div>
      <span className="hidden break-words pt-2 text-right text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100 sm:block">{Number(l.quantity) > 0 && count > 0 ? `${num(Number(l.quantity) * count)} ${unit}` : '-'}</span>
      <input type="text" aria-label={`Note, item ${n}`} placeholder="Note" maxLength={200} value={l.note} onChange={(e) => change(l.key, { note: e.target.value })} className={`${control} order-last col-span-2 w-full sm:order-none sm:col-span-1`} />
      <button type="button" onClick={() => remove(l.key)} aria-label={`Remove item ${n}`} className="flex h-9 items-center justify-center text-slate-600 hover:text-red-600 dark:text-slate-300"><X size={16} /></button>
    </li>
  );
});

const Box = ({ id, label, children }: { id: string; label: string; children: React.ReactNode }) => (
  <div className="min-w-0">
    <label htmlFor={id} className="mb-1 block text-sm font-semibold text-slate-800 dark:text-slate-200">{label}</label>
    {children}
  </div>
);

interface Props {
  /** The product that is changed, or null for a new one */
  start: BuiltProduct | null;
  /** The open project, or null to choose one */
  project: ProjectDetail | null;
  projects: ProjectRow[];
  customers: { id: string; name: string }[] | null;
  onClose: () => void;
  onSaved: (projectId: string, message: string) => void;
}

export function ProjectItemsForm({ start, project, projects, customers, onClose, onSaved }: Props) {
  const { items, error: loadError } = useItemChoices(true);
  const [projectId, setProjectId] = useState(project?.id || '');
  const [projectName, setProjectName] = useState('');
  const [customerId, setCustomerId] = useState(project?.customer?.id || '');
  const [product, setProduct] = useState(start?.name || '');
  const [count, setCount] = useState(start ? String(start.count) : '1');
  const [lines, setLines] = useState<FormLine[]>(() => (start ? start.items.filter((i) => !i.deleted).map((i) => line({ skuId: i.skuId, quantity: String(i.forOne), note: i.note || '' })) : [line(), line(), line()]));
  const [recipes, setRecipes] = useState<{ id: string; name: string; parts: { skuId: string; quantity: number; deleted: boolean }[] }[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tried, setTried] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    inventoryApi.getProductLists().then((r) => setRecipes(r.data)).catch(() => setRecipes([]));
  }, []);

  const options = useMemo(() => (items || []).map((i) => ({ value: i.id, label: i.name, hint: i.skuCode })), [items]);
  const byId = useMemo(() => new Map((items || []).map((i) => [i.id, i])), [items]);
  const find = useMemo(() => {
    const codes = new Map((items || []).map((i) => [plain(i.skuCode), i.id]));
    const names = new Map<string, string[]>();
    for (const i of items || []) names.set(plain(i.name), [...(names.get(plain(i.name)) || []), i.id]);
    return (text: string) => {
      const same = names.get(plain(text)) || [];
      return codes.get(plain(text)) || (same.length === 1 ? same[0] : '');
    };
  }, [items]);

  const change = useCallback((key: number, patch: Partial<FormLine>) => {
    setDirty(true);
    setLines((all) => all.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  }, []);
  const remove = useCallback((key: number) => {
    setDirty(true);
    setLines((all) => all.filter((l) => l.key !== key));
  }, []);

  const filled = lines.filter((l) => !isBlank(l));
  const isNew = (l: FormLine) => Boolean(items && !l.skuId && l.text.trim() && !find(l.text));
  const fresh = [...new Map(filled.filter(isNew).map((l) => [plain(l.text), l.text.trim()])).values()];
  const chosen = projects.find((p) => p.id === projectId);
  const howMany = Number(count) > 0 ? Number(count) : 0;

  const fill = (next: FormLine[], message: string) => {
    setLines(next.length ? next : [line()]);
    setDirty(true);
    setTried(false);
    setError(null);
    setNotice(message);
  };
  const read = async (file?: File) => {
    if (!file) return;
    setError(null);
    setNotice(null);
    try {
      const rows = await readFile(file);
      if (!rows) return setError('This sheet has no "Item" and "Quantity" headings. Download the sheet here and fill that one.');
      if (!rows.length) return setError('The sheet is empty. Fill in at least one item.');
      if (rows.length > 1000) return setError('One product can have 1000 items at most.');
      fill(
        rows.map((r) => {
          const skuId = (r.code && find(r.code)) || find(r.item);
          return line({ skuId, text: skuId ? '' : r.item || r.code || '', quantity: String(r.quantity), note: r.note.slice(0, 200) });
        }),
        `${countOf(rows.length, 'item')} read from ${file.name}. Check them, then save.`,
      );
    } catch {
      setError('This file could not be read. Choose an Excel or CSV file.');
    }
  };
  const download = () =>
    writeSheet(
      [project?.name || chosen?.name || projectName, product].filter(Boolean).join(' ') || 'project-items',
      filled.map((l) => ({ item: byId.get(l.skuId)?.name || l.text.trim(), code: byId.get(l.skuId)?.skuCode, quantity: Number(l.quantity) || l.quantity, note: l.note })),
      items || [],
    ).catch(() => setError('The Excel file could not be made.'));

  const sources: TypeOption[] = [
    ...projects.flatMap((p) => p.products.filter((x) => !(p.id === project?.id && x.name === start?.name)).map((x) => ({ value: `p|${p.id}|${x.name}`, label: x.name, hint: p.name }))),
    ...recipes.map((r) => ({ value: `r|${r.id}`, label: r.name, hint: 'Product in inventory' })),
  ];
  const copy = async (value: string) => {
    if (!value) return;
    setError(null);
    const label = sources.find((s) => s.value === value)?.label || '';
    if (value.startsWith('r|')) {
      const recipe = recipes.find((r) => r.id === value.slice(2));
      fill((recipe?.parts || []).filter((p) => !p.deleted).map((p) => line({ skuId: p.skuId, quantity: String(p.quantity) })), `Items copied from ${label}.`);
    } else {
      const [, id, ...rest] = value.split('|');
      try {
        const { data } = await projectItemsApi.get(id);
        const from = (data as ProjectDetail).products.find((p) => p.name === rest.join('|'));
        fill((from?.items || []).filter((i) => !i.deleted).map((i) => line({ skuId: i.skuId, quantity: String(i.forOne), note: i.note || '' })), `Items copied from ${label}.`);
      } catch (err) {
        return setError(serverMessage(err, 'The items could not be copied.'));
      }
    }
    if (!product) setProduct(label.slice(0, 60));
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setTried(true);
    setNotice(null);
    if (!project && !projectId && !projectName.trim()) return setError('Choose a project or type a new name.');
    if (!product.trim()) return setError('Enter the product you want to build.');
    if (!howMany) return setError('Enter how many you want to build.');
    if (!filled.length) return setError('Add at least one item.');
    if (filled.some((l) => !l.skuId && !l.text.trim())) return setError('One row has no item. Choose the item or remove the row.');
    const wrong = filled.filter((l) => badQuantity(l.quantity));
    if (wrong.length) return setError(`${wrong.length === 1 ? 'One quantity is' : `${wrong.length} quantities are`} not right: ${wrong.slice(0, 5).map((l) => byId.get(l.skuId)?.name || l.text).join(', ')}. Use a number more than zero, with 4 decimals at most.`);
    setSaving(true);
    setError(null);
    try {
      const { data } = await projectItemsApi.save({
        ...(project || projectId ? { projectId: project?.id || projectId } : { projectName: projectName.trim() }),
        customerId: customerId || undefined,
        product: product.trim(),
        ...(start ? { oldProduct: start.name } : {}),
        count: howMany,
        addNew: fresh.length > 0,
        items: filled.map((l) => ({ ...(l.skuId ? { skuId: l.skuId } : { name: l.text.trim() }), quantity: Number(l.quantity), note: l.note.trim() || undefined })),
      });
      onSaved(data.id, `${product.trim()} saved${data.added ? `, ${countOf(data.added, 'new item')} added to the inventory` : ''}.`);
    } catch (err) {
      setError(serverMessage(err, 'It could not be saved.'));
      setSaving(false);
    }
  };

  return (
    <AccessibleModal isOpen onClose={onClose} isDirty={dirty} title={start ? `Change ${start.name || 'items'}` : 'Items for a project'} subtitle={project?.name} icon={<Hammer size={20} />} maxWidth="max-w-4xl">
      <form onSubmit={save} noValidate className="space-y-4 p-4 sm:p-5">
        {!items && !loadError ? (
          <Loading label="Loading your items..." />
        ) : (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              {!project && (
                <Box id="pi-project" label="Project">
                  <TypeSelect
                    id="pi-project" options={projects.map((p) => ({ value: p.id, label: p.name, hint: p.customer?.name }))} value={projectId} placeholder="Choose, or type a new name" maxLength={120} className={`${control} w-full`}
                    onChange={(id) => { setDirty(true); setProjectId(id); setProjectName(''); setCustomerId(projects.find((p) => p.id === id)?.customer?.id || ''); }}
                    text={projectName} onText={(t) => { setDirty(true); setProjectName(t); setProjectId(''); }}
                  />
                  {projectName.trim() && !projectId && <span className={`mt-1 block text-xs ${soft}`}>New project</span>}
                </Box>
              )}
              {customers && (
                <Box id="pi-customer" label="Company (optional)">
                  <TypeSelect id="pi-customer" options={customers.map((c) => ({ value: c.id, label: c.name }))} value={customerId} onChange={(id) => { setDirty(true); setCustomerId(id); }} placeholder="Type to find the customer" className={`${control} w-full`} />
                </Box>
              )}
              <Box id="pi-product" label="Product you build">
                <input id="pi-product" maxLength={60} placeholder="For example Fire alarm panel" value={product} onChange={(e) => { setDirty(true); setProduct(e.target.value); }} className={`${control} w-full`} />
              </Box>
              <Box id="pi-count" label="How many do you build?">
                <input id="pi-count" type="text" inputMode="decimal" value={count} onChange={(e) => { setDirty(true); setCount(e.target.value); }} className={`${control} w-full`} />
              </Box>
            </div>

            <div className="flex flex-wrap items-center gap-2 border-t border-slate-200 pt-4 dark:border-[#2A3042]">
              <button type="button" onClick={() => void download()} className={plainBtn}><Download size={15} aria-hidden="true" /> {filled.length ? 'Download Excel' : 'Empty Excel sheet'}</button>
              <label className={`${plainBtn} cursor-pointer focus-within:ring-2 focus-within:ring-crm-blue`}>
                <Upload size={15} aria-hidden="true" /> Upload Excel
                <input type="file" accept=".xlsx,.xls,.csv" className="sr-only" onChange={(e) => { void read(e.target.files?.[0]); e.target.value = ''; }} />
              </label>
              {sources.length > 0 && <TypeSelect options={sources} value="" onChange={(v) => void copy(v)} label="Copy items from" placeholder="Copy items from..." boxClassName="w-full sm:w-64" className={`${control} w-full`} />}
            </div>
            {notice && <p role="status" className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm text-emerald-900 dark:border-emerald-500/40 dark:bg-emerald-500/10 dark:text-emerald-200">{notice}</p>}

            <div className="space-y-2">
              <div className={`${grid} text-xs font-bold text-slate-700 dark:text-slate-300`}>
                <span>Item</span>
                <span className="text-right">Quantity for 1</span>
                <span className="hidden text-right sm:block">{howMany ? `For ${num(howMany)}` : 'Total'}</span>
                <span className="hidden sm:block">Note</span>
                <span />
              </div>
              <ul className="space-y-2">
                {lines.map((l, i) => (
                  <Row key={l.key} l={l} n={i + 1} count={howMany} options={options} unit={byId.get(l.skuId)?.unit || ''} isNew={isNew(l)} wrong={!isBlank(l) && (tried || l.quantity.trim() !== '') && badQuantity(l.quantity)} change={change} remove={remove} />
                ))}
              </ul>
              <button type="button" onClick={() => setLines((all) => [...all, line()])} className={plainBtn}><Plus size={15} aria-hidden="true" /> Add item</button>
            </div>

            {fresh.length > 0 && (
              <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200">
                <p className="font-bold">{fresh.length === 1 ? '1 item is' : `${fresh.length} items are`} not in your inventory yet</p>
                <p className="break-words">{fresh.slice(0, 12).join(', ')}{fresh.length > 12 && ` and ${fresh.length - 12} more`}</p>
                <p className="mt-1">Check the spelling. When you save, they are added to the inventory. You can fill in price and GST later.</p>
              </div>
            )}
          </>
        )}
        <ErrorNote>{error || loadError}</ErrorNote>
        <div className="flex flex-wrap justify-end gap-2 border-t border-slate-200 pt-4 dark:border-[#2A3042]">
          <button type="button" onClick={onClose} className={plainBtn}>Cancel</button>
          <button type="submit" disabled={saving || !items} className={mainBtn}>{saving ? 'Saving' : fresh.length ? `Add ${countOf(fresh.length, 'new item')} and save` : 'Save'}</button>
        </div>
      </form>
    </AccessibleModal>
  );
}
