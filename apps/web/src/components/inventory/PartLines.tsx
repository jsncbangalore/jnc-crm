/** Choosing items and their quantities: used for a product's parts and a project's components. */
import React, { useEffect, useId, useMemo, useState } from 'react';
import { Plus, X } from 'lucide-react';
import { cleanSku } from '@crm/shared-validation';
import { inventoryApi, projectsApi } from '../../services/api';
import { UNITS } from './ItemFormModal';
import { ErrorNote, Field, control, mainBtn, plainBtn, serverMessage } from './inventoryUi';

export interface ItemChoice {
  id: string;
  skuCode: string;
  name: string;
  unit: string;
  isService: boolean;
  isProduct: boolean;
}
export interface Line {
  skuId: string;
  quantity: string;
}

export const soft = 'text-slate-600 dark:text-slate-400';

/** Loads the items each time a form opens, so an item added a moment ago is there */
export function useItemChoices(open: boolean) {
  const [items, setItems] = useState<ItemChoice[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    let live = true;
    setError(null);
    projectsApi
      .items()
      .then((r) => live && setItems(r.data))
      .catch((err) => live && setError(serverMessage(err, 'The items could not be loaded.')));
    return () => {
      live = false;
    };
  }, [open]);
  const add = (item: ItemChoice) => setItems((all) => [...(all || []), item]);
  return { items, error, add };
}

/** "Steel frame" becomes STEEL-FRAME; with `more` a number is added, for a code that is already used */
const codeFrom = (name: string, more: boolean) => {
  const base = name.toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-$/, '');
  return more || !base ? `${base || 'ITEM'}-${Date.now().toString().slice(-6)}` : base;
};

/** A new item without leaving the form. Price, GST and stock are filled in later on the item itself. */
function QuickItem({ start, all, goods, onClose, onAdded }: { start: string; all: ItemChoice[]; goods?: boolean; onClose: () => void; onAdded: (item: ItemChoice) => void }) {
  const [name, setName] = useState(start);
  const [unit, setUnit] = useState('Nos');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const add = async () => {
    const wanted = name.trim();
    if (!wanted) return setError('Enter the item name.');
    const same = all.find((i) => i.name.trim().toLowerCase() === wanted.toLowerCase());
    if (same) return setError(`"${same.name}" (${same.skuCode}) is already in your inventory${same.isProduct ? ' as a product with its own parts' : ''}.`);
    setSaving(true);
    setError(null);
    try {
      const create = (skuCode: string) => inventoryApi.createSku({ name: wanted, unit, category: 'General', skuCode, reorderPoint: 0, reorderQty: 0, ...(goods ? { isService: false } : {}) });
      const own = cleanSku(code);
      // A code made here may belong to another item, even a deleted one: then make another code
      const { data } = await create(own || codeFrom(wanted, false)).catch((err) => {
        if (own || !/^Code /.test(serverMessage(err, ''))) throw err;
        return create(codeFrom(wanted, true));
      });
      onAdded({ id: data.id, skuCode: data.skuCode, name: data.name, unit: data.unit || unit, isService: Boolean(data.isService), isProduct: false });
    } catch (err) {
      setError(serverMessage(err, 'The item could not be added.'));
      setSaving(false);
    }
  };
  // Enter adds the item and must not send the form around it; Escape must not close that form
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') {
      e.preventDefault();
      if (!saving) void add();
    } else if (e.key === 'Escape') {
      e.stopPropagation();
      onClose();
    }
  };
  return (
    <div role="group" aria-label="New item" onKeyDown={onKeyDown} className="space-y-3 rounded-lg border border-crm-blue p-3">
      <ErrorNote>{error}</ErrorNote>
      <Field label="New item name"><input autoFocus maxLength={200} value={name} onChange={(e) => setName(e.target.value)} className={`${control} w-full`} /></Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Unit"><select value={unit} onChange={(e) => setUnit(e.target.value)} className={`${control} w-full`}>{UNITS.map((u) => <option key={u}>{u}</option>)}</select></Field>
        <Field label="Item code (optional)"><input maxLength={50} value={code} onChange={(e) => setCode(e.target.value)} placeholder="Made for you if empty" className={`${control} w-full`} /></Field>
      </div>
      <p className={`text-xs ${soft}`}>It is saved in your inventory with no stock and 18% GST. Open it there to set the price, GST and stock.</p>
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onClose} className={plainBtn}>Cancel</button>
        <button type="button" disabled={saving} onClick={() => void add()} className={mainBtn}>{saving ? 'Adding' : 'Add item'}</button>
      </div>
    </div>
  );
}

const SHOWN = 30;

/** Type a name or code, then choose with the mouse or the arrow keys. */
export function ItemPicker({ items, all, goods, label, onPick, onNew, placeholder = 'Type a name or code' }: {
  items: ItemChoice[] | null;
  /** Every item, also those that cannot be chosen here: a new one must not repeat them */
  all?: ItemChoice[] | null;
  /** A new item here must be goods, never a service */
  goods?: boolean;
  label: string;
  onPick: (item: ItemChoice) => void;
  /** Lets people add an item that is not in the inventory yet */
  onNew?: (item: ItemChoice) => void;
  placeholder?: string;
}) {
  const id = useId();
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  const [adding, setAdding] = useState(false);

  const found = useMemo(() => {
    const words = text.toLowerCase().split(/\s+/).filter(Boolean);
    return (items || []).filter((i) => words.every((w) => `${i.name} ${i.skuCode}`.toLowerCase().includes(w)));
  }, [items, text]);
  const shown = found.slice(0, SHOWN);
  const rows = shown.length + (onNew ? 1 : 0); // the last row adds a new item

  const pick = (item?: ItemChoice) => {
    if (!item) return;
    onPick(item);
    setText('');
    setAt(0);
    setOpen(false);
  };
  const startNew = () => {
    setOpen(false);
    setAdding(true);
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      setOpen(true);
      setAt((n) => (rows ? (n + (e.key === 'ArrowDown' ? 1 : -1) + rows) % rows : 0));
    } else if (e.key === 'Enter') {
      e.preventDefault(); // chooses, and must not send the form
      if (open && onNew && at === shown.length) startNew();
      else if (open) pick(shown[at]);
    } else if (e.key === 'Escape' && open) {
      e.stopPropagation(); // closes the list, not the form
      setOpen(false);
    }
  };

  if (adding && onNew) {
    return (
      <QuickItem
        start={text.trim()}
        all={all || items || []}
        goods={goods}
        onClose={() => setAdding(false)}
        onAdded={(item) => {
          setAdding(false);
          setText('');
          setAt(0);
          onNew(item);
        }}
      />
    );
  }

  return (
    <div onBlur={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setOpen(false)}>
      <input
        type="text"
        role="combobox"
        aria-label={label}
        aria-expanded={open}
        aria-controls={id}
        aria-activedescendant={open && at < rows ? `${id}-${at}` : undefined}
        autoComplete="off"
        disabled={!items}
        placeholder={items ? placeholder : 'Loading items'}
        value={text}
        onClick={() => setOpen(true)}
        onChange={(e) => {
          setText(e.target.value);
          setAt(0);
          setOpen(true);
        }}
        onKeyDown={onKeyDown}
        className={`${control} w-full`}
      />
      {open && items && (
        <ul id={id} role="listbox" aria-label={label} tabIndex={-1} className="mt-1 max-h-56 overflow-y-auto rounded-lg border border-slate-300 bg-white text-sm text-slate-900 dark:border-[#2A3042] dark:bg-[#141722] dark:text-slate-100">
          {shown.map((i, n) => (
            <li
              key={i.id}
              id={`${id}-${n}`}
              role="option"
              aria-selected={n === at}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(i)}
              onMouseEnter={() => setAt(n)}
              className={`flex cursor-pointer items-baseline justify-between gap-3 px-3 py-2 ${n === at ? 'bg-slate-100 dark:bg-white/10' : ''}`}
            >
              <span className="min-w-0 break-words">{i.name}</span>
              <span className={`shrink-0 text-xs ${soft}`}>{i.skuCode}{i.isService ? ' · service' : i.isProduct ? ' · product' : ''}</span>
            </li>
          ))}
          {!shown.length && <li className={`px-3 py-2 ${soft}`}>No item matches.</li>}
          {found.length > SHOWN && <li className={`px-3 py-2 text-xs ${soft}`}>{found.length - SHOWN} more. Type more letters to find them.</li>}
          {onNew && (
            <li
              id={`${id}-${shown.length}`}
              role="option"
              aria-selected={at === shown.length}
              onMouseDown={(e) => e.preventDefault()}
              onClick={startNew}
              onMouseEnter={() => setAt(shown.length)}
              className={`sticky bottom-0 flex cursor-pointer items-center gap-2 border-t border-slate-200 bg-white px-3 py-2 font-semibold text-crm-blue dark:border-[#2A3042] dark:bg-[#141722] ${at === shown.length ? 'underline' : ''}`}
            >
              <Plus size={15} aria-hidden="true" /> <span className="min-w-0 break-words">{text.trim() ? `Add "${text.trim()}" as a new item` : 'Add a new item'}</span>
            </li>
          )}
        </ul>
      )}
    </div>
  );
}

/** The list of chosen items, each with a quantity box, and a box to add one more. */
export function PartLines({ items, all, lines, onChange, onNew, label = 'Add an item' }: { items: ItemChoice[] | null; all?: ItemChoice[] | null; lines: Line[]; onChange: (lines: Line[]) => void; onNew?: (item: ItemChoice) => void; label?: string }) {
  const byId = useMemo(() => new Map((items || []).map((i) => [i.id, i])), [items]);
  const left = useMemo(() => items && items.filter((i) => !lines.some((l) => l.skuId === i.id)), [items, lines]);
  return (
    <div className="space-y-2">
      {lines.length > 0 && (
        <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200 text-sm text-slate-900 dark:divide-[#2A3042] dark:border-[#2A3042] dark:text-slate-100">
          {lines.map((l) => {
            const item = byId.get(l.skuId);
            const name = item?.name || (items ? 'Deleted item' : '...');
            return (
              <li key={l.skuId} className="flex items-center gap-2 px-3 py-2">
                <span className="min-w-0 flex-1 break-words">{name}<span className={`block text-xs ${soft}`}>{item?.skuCode}</span></span>
                <input
                  type="number"
                  min="0"
                  step="any"
                  inputMode="decimal"
                  aria-label={`Quantity of ${name}`}
                  value={l.quantity}
                  onChange={(e) => onChange(lines.map((x) => (x.skuId === l.skuId ? { ...x, quantity: e.target.value } : x)))}
                  className={`${control} w-24 text-right`}
                />
                <span className={`w-10 text-xs ${soft}`}>{item?.unit}</span>
                <button type="button" onClick={() => onChange(lines.filter((x) => x.skuId !== l.skuId))} aria-label={`Remove ${name}`} className="p-1.5 text-slate-600 hover:text-red-600 dark:text-slate-300"><X size={15} /></button>
              </li>
            );
          })}
        </ul>
      )}
      <ItemPicker items={left} all={all || items} label={label} placeholder={`${label}: type a name or code`} onPick={(i) => onChange([...lines, { skuId: i.id, quantity: '1' }])} onNew={onNew && ((i) => { onNew(i); onChange([...lines, { skuId: i.id, quantity: '1' }]); })} />
    </div>
  );
}

/** The lines as numbers, or the reason they cannot be saved */
export function readLines(lines: Line[]): { lines: { skuId: string; quantity: number }[]; problem: string | null } {
  const read = lines.map((l) => ({ skuId: l.skuId, quantity: Number(l.quantity) }));
  return { lines: read, problem: read.some((l) => !(l.quantity > 0)) ? 'Enter a quantity more than zero on each line.' : null };
}
