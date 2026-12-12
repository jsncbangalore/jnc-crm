/** Forms of the Components tab: add components in four ways, change one, and move stock for the project. */
import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeftRight, Boxes, FileSpreadsheet, Pencil } from 'lucide-react';
import { AccessibleModal } from '../common/AccessibleModal';
import { projectsApi } from '../../services/api';
import { ErrorNote, Field, control, countOf, mainBtn, num, plainBtn, serverMessage, withStockConfirm } from '../inventory/inventoryUi';
import { ItemPicker, Line, PartLines, readLines, soft, useItemChoices } from '../inventory/PartLines';

export interface Part {
  id: string;
  skuId: string;
  skuCode: string;
  name: string;
  unit: string;
  isService: boolean;
  deleted: boolean;
  group: string;
  needed: number;
  held: number | null;
  used: number | null;
  free: number | null;
  toSetAside: number | null;
  missing: number | null;
  marked: number | null;
  returnable: number | null;
  buying: number;
}
export type AddHow = 'items' | 'product' | 'project' | 'excel';
export type MoveKind = 'mark' | 'issue' | 'unmark' | 'return';

const full = `${control} w-full`;
const round = (n: number) => Math.round(n * 10000) / 10000;

const Buttons = ({ saving, label, disabled, onClose }: { saving: boolean; label: string; disabled?: boolean; onClose: () => void }) => (
  <div className="flex justify-end gap-2 border-t border-slate-200 pt-4 dark:border-[#2A3042]">
    <button type="button" onClick={onClose} className={plainBtn}>Cancel</button>
    <button type="submit" disabled={saving || disabled} className={mainBtn}>{saving ? 'Saving' : label}</button>
  </div>
);

const GroupField = ({ value, groups, onChange }: { value: string; groups: string[]; onChange: (v: string) => void }) => (
  <Field label="Group (optional)">
    <input list="component-groups" maxLength={60} placeholder="Ground floor" value={value} onChange={(e) => onChange(e.target.value)} className={full} />
    <datalist id="component-groups">{groups.map((g) => <option key={g} value={g} />)}</datalist>
  </Field>
);

// ─── Add ───────────────────────────────────────────────────────────────────

interface SheetLine {
  skuCode: string;
  quantity: number;
  group: string;
}
const HEADS: Record<string, keyof SheetLine> = {
  itemcode: 'skuCode', code: 'skuCode', sku: 'skuCode', skucode: 'skuCode', partnumber: 'skuCode', partno: 'skuCode', componentcode: 'skuCode',
  quantity: 'quantity', qty: 'quantity', needed: 'quantity', required: 'quantity',
  group: 'group', area: 'group', location: 'group', floor: 'group',
};

async function readSheet(file: File): Promise<{ lines: SheetLine[]; wrong: string[] }> {
  const XLSX = await import('xlsx');
  const book = XLSX.read(await file.arrayBuffer(), { type: 'array' });
  const lines: SheetLine[] = [];
  const wrong: string[] = [];
  for (const name of book.SheetNames) {
    const cells = XLSX.utils.sheet_to_json(book.Sheets[name], { header: 1, defval: '' }) as any[][];
    const headOf = (row: any[]) => row.map((c) => HEADS[String(c).toLowerCase().replace(/[^a-z]/g, '')]);
    const at = cells.findIndex((row) => headOf(row).includes('skuCode') && headOf(row).includes('quantity'));
    if (at < 0) continue;
    const heads = headOf(cells[at]);
    const cell = (row: any[], k: keyof SheetLine) => String(row[heads.indexOf(k)] ?? '').trim();
    cells.slice(at + 1).forEach((row, n) => {
      const skuCode = cell(row, 'skuCode');
      const typed = cell(row, 'quantity');
      if (!skuCode && !typed) return;
      const quantity = round(Number(typed.replace(/,/g, '')));
      if (!skuCode) wrong.push(`Row ${at + n + 2}: no item code.`);
      else if (!(quantity > 0)) wrong.push(`${skuCode}: "${typed}" is not a quantity.`);
      else lines.push({ skuCode, quantity, group: (heads.includes('group') ? cell(row, 'group') : '').slice(0, 60) });
    });
  }
  return { lines, wrong };
}

const TITLE: Record<AddHow, string> = { items: 'Add components', product: 'Add from a product', project: 'Copy from another project', excel: 'Import components' };

export function AddComponentsModal({ projectId, how, groups, onClose, onDone }: { projectId: string; how: AddHow | null; groups: string[]; onClose: () => void; onDone: (message: string) => void }) {
  const { items, error: loadError } = useItemChoices(how === 'items' || how === 'product');
  const [lines, setLines] = useState<Line[]>([]);
  const [group, setGroup] = useState('');
  const [product, setProduct] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [projects, setProjects] = useState<{ id: string; name: string }[]>([]);
  const [from, setFrom] = useState('');
  const [sheet, setSheet] = useState<{ name: string; lines: SheetLine[]; wrong: string[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!how) return;
    setLines([]);
    setGroup('');
    setProduct('');
    setQuantity('1');
    setFrom('');
    setSheet(null);
    setError(null);
    setSaving(false);
    if (how === 'project') projectsApi.list().then((r) => setProjects(r.data.projects)).catch((err) => setError(serverMessage(err, 'The projects could not be loaded.')));
  }, [how]);

  if (!how) return null;
  const chosen = items?.find((i) => i.id === product);

  const read = async (file?: File) => {
    if (!file) return;
    setError(null);
    setSheet(null);
    try {
      const got = await readSheet(file);
      if (!got.lines.length && !got.wrong.length) return setError('No components found. The sheet needs a heading row with "Item code" and "Quantity".');
      setSheet({ name: file.name, ...got });
    } catch {
      setError('This file could not be read. Choose an Excel or CSV file.');
    }
  };
  const example = async () => {
    const XLSX = await import('xlsx');
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['Item code', 'Quantity', 'Group']]), 'Components');
    XLSX.writeFile(book, 'components.xlsx');
  };

  const run = async (): Promise<string | null> => {
    if (how === 'items') {
      const got = readLines(lines);
      if (!lines.length) return setError('Choose at least one component.'), null;
      if (got.problem) return setError(got.problem), null;
      await projectsApi.addParts(projectId, got.lines.map((l) => ({ ...l, group: group.trim() })));
      return `${countOf(lines.length, 'component')} added.`;
    }
    if (how === 'product') {
      if (!chosen) return setError('Choose the product.'), null;
      if (!(Number(quantity) > 0)) return setError('Enter how many are needed.'), null;
      await projectsApi.addProduct(projectId, { skuId: product, quantity: Number(quantity), group: group.trim() });
      return `Components for ${num(Number(quantity))} x ${chosen.name} added.`;
    }
    if (how === 'project') {
      if (!from) return setError('Choose the project.'), null;
      const { data } = await projectsApi.copyParts(projectId, from);
      return `${countOf(data.count, 'component')} copied.`;
    }
    if (!sheet?.lines.length) return setError('Choose the file.'), null;
    const { data } = await projectsApi.addParts(projectId, sheet.lines, 'set');
    return `${countOf(data.count, 'component')} imported.`;
  };
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const message = await run();
      if (message) return onDone(message);
    } catch (err) {
      setError(serverMessage(err, 'The components could not be added.'));
    }
    setSaving(false);
  };

  return (
    <AccessibleModal isOpen onClose={onClose} isDirty={lines.length > 0} title={TITLE[how]} icon={how === 'excel' ? <FileSpreadsheet size={20} /> : <Boxes size={20} />} maxWidth="max-w-xl">
      <form onSubmit={save} noValidate className="space-y-4 p-4 sm:p-5">
        <ErrorNote>{error || loadError}</ErrorNote>
        {how === 'items' && (
          <>
            <PartLines items={items} lines={lines} onChange={setLines} label="Add a component" />
            <GroupField value={group} groups={groups} onChange={setGroup} />
          </>
        )}
        {how === 'product' && (
          <>
            {chosen ? (
              <p className="flex flex-wrap items-center gap-3 text-sm text-slate-900 dark:text-slate-100"><b>{chosen.name}</b><button type="button" onClick={() => setProduct('')} className="font-semibold text-crm-blue hover:underline">Change</button></p>
            ) : items && !items.some((i) => i.isProduct) ? (
              <p className="text-sm text-slate-700 dark:text-slate-300">There are no products yet. Add one in Inventory, on the Products tab.</p>
            ) : (
              <ItemPicker items={items && items.filter((i) => i.isProduct)} label="Product" onPick={(i) => setProduct(i.id)} />
            )}
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="How many"><input type="number" min="0" step="any" inputMode="decimal" value={quantity} onChange={(e) => setQuantity(e.target.value)} className={full} /></Field>
              <GroupField value={group} groups={groups} onChange={setGroup} />
            </div>
            <p className={`text-sm ${soft}`}>The parts are copied to this project. Changing them here does not change the product.</p>
          </>
        )}
        {how === 'project' && (
          <Field label="Project" hint="Quantities and groups are copied. They are added to what is already here.">
            <select value={from} onChange={(e) => setFrom(e.target.value)} className={full}>
              <option value="">Choose a project</option>
              {projects.filter((p) => p.id !== projectId).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </Field>
        )}
        {how === 'excel' && (
          <>
            <p className="text-sm text-slate-700 dark:text-slate-300">The sheet needs the headings Item code and Quantity. Group is optional. A component already on the list gets the quantity from the sheet.</p>
            <div className="flex flex-wrap gap-2">
              <label className={`${plainBtn} cursor-pointer focus-within:ring-2 focus-within:ring-crm-blue`}>
                {sheet ? 'Choose another file' : 'Choose file'}
                <input type="file" accept=".xlsx,.xls,.csv" className="sr-only" onChange={(e) => { void read(e.target.files?.[0]); e.target.value = ''; }} />
              </label>
              <button type="button" onClick={() => void example()} className={plainBtn}>Download empty sheet</button>
            </div>
            {sheet && <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">{sheet.name}: {countOf(sheet.lines.length, 'component')} ready</p>}
            {sheet && sheet.wrong.length > 0 && (
              <div className="text-sm text-red-800 dark:text-red-200">
                <p className="font-semibold">Correct these rows in the sheet and choose it again:</p>
                <ul className="mt-1 list-disc pl-5">{sheet.wrong.slice(0, 8).map((w) => <li key={w}>{w}</li>)}</ul>
                {sheet.wrong.length > 8 && <p>and {sheet.wrong.length - 8} more</p>}
              </div>
            )}
          </>
        )}
        <Buttons saving={saving} disabled={how === 'excel' && (!sheet?.lines.length || sheet.wrong.length > 0)} label={how === 'project' ? 'Copy' : how === 'excel' ? 'Import' : 'Add'} onClose={onClose} />
      </form>
    </AccessibleModal>
  );
}

// ─── Change one ────────────────────────────────────────────────────────────

export function ChangeComponentModal({ projectId, part, groups, onClose, onDone }: { projectId: string; part: Part | null; groups: string[]; onClose: () => void; onDone: (message: string) => void }) {
  const [quantity, setQuantity] = useState('');
  const [group, setGroup] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!part) return;
    setQuantity(String(part.needed));
    setGroup(part.group);
    setError(null);
    setSaving(false);
  }, [part]);

  if (!part) return null;
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!(Number(quantity) > 0)) return setError('Enter a quantity more than zero.');
    setSaving(true);
    try {
      await projectsApi.changePart(projectId, part.id, { quantity: Number(quantity), group: group.trim() });
      onDone(`${part.name} saved.`);
    } catch (err) {
      setError(serverMessage(err, 'It could not be saved.'));
      setSaving(false);
    }
  };
  return (
    <AccessibleModal isOpen onClose={onClose} title="Change component" subtitle={part.name} icon={<Pencil size={18} />} maxWidth="max-w-md">
      <form onSubmit={save} noValidate className="space-y-4 p-4 sm:p-5">
        <ErrorNote>{error}</ErrorNote>
        <Field label={`Needed (${part.unit})`}><input type="number" min="0" step="any" inputMode="decimal" value={quantity} onChange={(e) => setQuantity(e.target.value)} className={full} /></Field>
        <GroupField value={group} groups={groups} onChange={setGroup} />
        <Buttons saving={saving} label="Save" onClose={onClose} />
      </form>
    </AccessibleModal>
  );
}

// ─── Stock ─────────────────────────────────────────────────────────────────

const MOVE: Record<MoveKind, { title: string; text: string; button: string; done: string; empty: string }> = {
  mark: { title: 'Set aside', text: 'Keeps free stock for this project. The goods stay in the warehouse.', button: 'Set aside', done: 'set aside', empty: 'There is no free stock of these components.' },
  issue: { title: 'Use', text: 'Takes the goods out of stock for this project. Goods set aside go first.', button: 'Take out of stock', done: 'taken out of stock', empty: 'There are no goods on this list.' },
  unmark: { title: 'Give back', text: 'Makes goods that are set aside free for others again.', button: 'Give back', done: 'given back', empty: 'Nothing is set aside.' },
  return: { title: 'Return to stock', text: 'For goods that were taken out but not needed. They come back into stock, set aside for this project.', button: 'Return', done: 'returned to stock', empty: 'Nothing was taken out for this project.' },
};

interface MoveRow {
  skuId: string;
  name: string;
  skuCode: string;
  unit: string;
  start: number;
  most: number;
  hint: string;
}

export function MoveStockModal({ projectId, kind, rows, onClose, onDone }: { projectId: string; kind: MoveKind | null; rows: Part[]; onClose: () => void; onDone: (message: string) => void }) {
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // One row for each item, also when it is in several groups: its stock is one number
  const list = useMemo(() => {
    const byItem = new Map<string, MoveRow>();
    if (!kind) return [];
    for (const r of rows) {
      if (r.isService || r.deleted) continue;
      const there = byItem.get(r.skuId);
      if (there) {
        if (kind === 'mark') there.start = round(there.start + (r.toSetAside || 0));
        continue;
      }
      const [free, marked, back] = [r.free || 0, r.marked || 0, r.returnable || 0];
      const row = { skuId: r.skuId, name: r.name, skuCode: r.skuCode, unit: r.unit };
      if (kind === 'mark') byItem.set(r.skuId, { ...row, start: r.toSetAside || 0, most: free, hint: `${num(free)} free` });
      if (kind === 'issue') byItem.set(r.skuId, { ...row, start: marked, most: Infinity, hint: `${num(marked)} set aside, ${num(free)} free` });
      if (kind === 'unmark') byItem.set(r.skuId, { ...row, start: 0, most: marked, hint: `${num(marked)} set aside` });
      if (kind === 'return') byItem.set(r.skuId, { ...row, start: 0, most: back, hint: `${num(back)} taken out` });
    }
    return [...byItem.values()].filter((r) => r.most > 0);
  }, [kind, rows]);

  useEffect(() => {
    setTyped({});
    setNote('');
    setError(null);
    setSaving(false);
  }, [kind]);

  if (!kind) return null;
  const words = MOVE[kind];
  const valueOf = (r: MoveRow) => typed[r.skuId] ?? (r.start ? String(r.start) : '');
  const chosen = list.map((r) => ({ ...r, quantity: Number(valueOf(r) || 0) })).filter((r) => r.quantity !== 0);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chosen.length) return setError('Enter at least one quantity.');
    const wrong = chosen.find((r) => !(r.quantity > 0) || r.quantity > r.most);
    if (wrong) return setError(wrong.quantity > 0 ? `${wrong.name}: the most is ${num(wrong.most)}.` : `${wrong.name}: enter a quantity more than zero.`);
    setSaving(true);
    setError(null);
    try {
      const res = await withStockConfirm((extra) =>
        projectsApi.moveStock(projectId, { action: kind, lines: chosen.map((r) => ({ skuId: r.skuId, quantity: r.quantity })), ...(note.trim() ? { note: note.trim() } : {}), ...extra }),
      );
      if (res) return onDone(`${countOf(chosen.length, 'component')} ${words.done}.`);
    } catch (err) {
      setError(serverMessage(err, 'The stock could not be changed.'));
    }
    setSaving(false);
  };

  return (
    <AccessibleModal isOpen onClose={onClose} title={words.title} icon={<ArrowLeftRight size={20} />} maxWidth="max-w-xl">
      <form onSubmit={save} noValidate className="space-y-4 p-4 sm:p-5">
        <p className="text-sm text-slate-700 dark:text-slate-300">{words.text}</p>
        <ErrorNote>{error}</ErrorNote>
        {list.length ? (
          <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200 text-sm text-slate-900 dark:divide-[#2A3042] dark:border-[#2A3042] dark:text-slate-100">
            {list.map((r) => (
              <li key={r.skuId} className="flex items-center gap-2 px-3 py-2">
                <span className="min-w-0 flex-1 break-words">{r.name}<span className={`block text-xs ${soft}`}>{r.skuCode} · {r.hint}</span></span>
                <input type="number" min="0" step="any" inputMode="decimal" aria-label={`Quantity of ${r.name}`} value={valueOf(r)} onChange={(e) => setTyped((t) => ({ ...t, [r.skuId]: e.target.value }))} className={`${control} w-24 text-right`} />
                <span className={`w-10 text-xs ${soft}`}>{r.unit}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">{words.empty}</p>
        )}
        {(kind === 'issue' || kind === 'return') && list.length > 0 && <Field label="Note (optional)"><input maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} className={full} /></Field>}
        <Buttons saving={saving} disabled={!list.length} label={words.button} onClose={onClose} />
      </form>
    </AccessibleModal>
  );
}
