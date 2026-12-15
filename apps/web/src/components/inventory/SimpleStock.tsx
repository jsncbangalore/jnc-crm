/** Simple inventory: a list with names and numbers, and three things to do with each item. */
import React, { useEffect, useState } from 'react';
import { ClipboardCheck, Minus, Plus } from 'lucide-react';
import { inventoryApi } from '../../services/api';
import { AccessibleModal } from '../common/AccessibleModal';
import { ErrorNote, Field, Photo, StatusBadge, StockRow, Warehouse, control, mainBtn, num, plainBtn, serverMessage, withStockConfirm } from './inventoryUi';

export type SimpleKind = 'in' | 'out' | 'count';
const KINDS = {
  in: { button: 'Received', title: 'Received', ask: 'How many came in?', who: 'From whom (optional)', reason: 'Received', Icon: Plus },
  out: { button: 'Used', title: 'Used', ask: 'How many were used?', who: 'For whom or what (optional)', reason: 'Used', Icon: Minus },
  count: { button: 'Count', title: 'Count', ask: 'How many are there now?', who: 'Note (optional)', reason: 'Counted', Icon: ClipboardCheck },
} as const;

export const StockButtons = ({ item, onAction }: { item: StockRow; onAction: (item: StockRow, kind: SimpleKind) => void }) => (
  <div className="grid grid-cols-3 gap-2 sm:flex">
    {(Object.keys(KINDS) as SimpleKind[]).map((k) => {
      const { button, Icon } = KINDS[k];
      return <button key={k} type="button" onClick={() => onAction(item, k)} aria-label={`${button}: ${item.name}`} className={`${plainBtn} min-h-[40px] !px-2.5`}><Icon size={14} aria-hidden="true" /> {button}</button>;
    })}
  </div>
);

export const SimpleList = ({ rows, canManage, onOpen, onAction }: { rows: StockRow[]; canManage: boolean; onOpen: (id: string) => void; onAction: (item: StockRow, kind: SimpleKind) => void }) => (
  <ul className="space-y-2">
    {rows.map((r) => (
      <li key={r.id} className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-3 dark:border-[#2A3042] dark:bg-[#181B26] sm:flex-row sm:items-center">
        <button type="button" onClick={() => onOpen(r.id)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
          {r.photo && <Photo src={r.photo} size={40} />}
          <span className="min-w-0 flex-1">
            <span className="block break-words font-bold text-slate-950 hover:text-crm-blue dark:text-white">{r.name}</span>
            {r.location && <span className="block text-sm text-slate-600 dark:text-slate-400">{r.location}</span>}
          </span>
          <span className="shrink-0 text-right">
            {!r.isService && <span className="block whitespace-nowrap text-lg font-black tabular-nums text-slate-950 dark:text-white">{num(r.onHand)} <span className="text-sm font-semibold">{r.unit}</span></span>}
            <StatusBadge status={r.status} />
          </span>
        </button>
        {canManage && !r.isService && <StockButtons item={r} onAction={onAction} />}
      </li>
    ))}
  </ul>
);

export function SimpleStockModal({ item, kind, warehouses, onClose, onDone }: { item: StockRow | null; kind: SimpleKind; warehouses: Warehouse[]; onClose: () => void; onDone: (message: string) => void }) {
  const [quantity, setQuantity] = useState('');
  const [who, setWho] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    setQuantity('');
    setWho('');
    setWarehouseId('');
    setError(null);
    setSaving(false);
  }, [item, kind]);
  if (!item) return null;

  const k = KINDS[kind];
  const many = warehouses.length > 1;
  const here = warehouseId ? item.warehouses.find((w) => w.id === warehouseId)?.onHand ?? 0 : item.onHand;
  const n = Number(quantity);
  const ok = quantity.trim() !== '' && Number.isFinite(n) && n >= 0 && (n > 0 || kind === 'count');
  const after = !ok ? null : kind === 'in' ? here + n : kind === 'out' ? here - n : n;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ok) return setError('Enter the number.');
    if (kind === 'count' && many && !warehouseId) return setError('Choose the place you counted.');
    setSaving(true);
    setError(null);
    try {
      const res = await withStockConfirm((extra) => inventoryApi.stockAction({ skuId: item.id, action: kind, quantity: n, reason: k.reason, note: who.trim() || undefined, warehouseId: warehouseId || undefined, ...extra }));
      if (res) return onDone(`${item.name}: ${num(res.data.onHand)} ${item.unit} now.`);
    } catch (err) {
      setError(serverMessage(err, 'It could not be saved.'));
    }
    setSaving(false);
  };
  return (
    <AccessibleModal isOpen onClose={onClose} isDirty={Boolean(quantity || who)} title={k.title} subtitle={`${item.name} · ${num(item.onHand)} ${item.unit} now`} icon={<k.Icon size={20} className="text-crm-blue" />} maxWidth="max-w-md">
      <form onSubmit={save} noValidate autoComplete="off" className="space-y-4 p-4 sm:p-5">
        <Field label={`${k.ask} (${item.unit})`}><input autoFocus type="number" min={0} step="any" inputMode="decimal" value={quantity} onChange={(e) => setQuantity(e.target.value)} className={`${control} w-full !text-lg font-bold`} /></Field>
        {many && (
          <Field label="Place">
            <select value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)} className={`${control} w-full`}>
              <option value="">{kind === 'count' ? 'Choose' : kind === 'in' ? warehouses[0].name : 'Wherever there is stock'}</option>
              {warehouses.map((w, i) => (kind === 'in' && i === 0 ? null : <option key={w.id} value={w.id}>{w.name}</option>))}
            </select>
          </Field>
        )}
        <Field label={k.who}><input maxLength={500} value={who} onChange={(e) => setWho(e.target.value)} className={`${control} w-full`} /></Field>
        {after !== null && <p className={`text-base font-bold ${after < 0 ? 'text-red-600 dark:text-red-400' : 'text-slate-900 dark:text-slate-100'}`}>{num(here)} → {num(after)} {item.unit}</p>}
        <ErrorNote>{error}</ErrorNote>
        <div className="flex justify-end gap-2 border-t border-slate-200 pt-4 dark:border-[#2A3042]">
          <button type="button" onClick={onClose} className={plainBtn}>Cancel</button>
          <button type="submit" disabled={saving} className={mainBtn}>{saving ? 'Saving' : 'Save'}</button>
        </div>
      </form>
    </AccessibleModal>
  );
}
