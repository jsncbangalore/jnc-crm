/** One form for every stock change: in, out, used on a project, set aside, counted, or moved to another warehouse. */
import { ProjectSelect } from '../projects/ProjectSelect';
import React, { useEffect, useState } from 'react';
import { ArrowLeftRight } from 'lucide-react';
import { AccessibleModal } from '../common/AccessibleModal';
import { inventoryApi } from '../../services/api';
import { ErrorNote, Field, StockAction, StockRow, Warehouse, control, mainBtn, num, plainBtn, serverMessage, withStockConfirm } from './inventoryUi';

export type ActionKind = StockAction | 'transfer';

interface Props {
  item: StockRow | null;
  start?: ActionKind;
  warehouses: Warehouse[];
  canSeeCost: boolean;
  onClose: () => void;
  onDone: (message: string) => void;
  onNewBill: (item: StockRow) => void;
}

const KINDS: [ActionKind, string, string][] = [
  ['in', 'Add', 'Goods that came in without a bill'],
  ['out', 'Remove', 'Damaged, lost, sample or own use'],
  ['issue', 'Use on project', 'Goods leave the store for a project'],
  ['mark', 'Set aside', 'Keep for a project, still in the store'],
  ['unmark', 'Release', 'No longer kept for a project'],
  ['transfer', 'Move', 'To another warehouse'],
  ['count', 'Correct', 'Set the quantity you counted'],
];

const REASONS: Partial<Record<ActionKind, string[]>> = {
  in: ['Opening stock', 'Returned by customer', 'Returned from project', 'Found', 'Made in house', 'Other'],
  out: ['Damaged', 'Lost', 'Sample given', 'Own use', 'Returned to supplier', 'Expired', 'Other'],
  count: ['Count corrected', 'Wrong entry before', 'Other'],
};

export function StockActionModal({ item, start = 'in', warehouses, canSeeCost, onClose, onDone, onNewBill }: Props) {
  const [kind, setKind] = useState<ActionKind>(start);
  const [quantity, setQuantity] = useState('');
  const [reason, setReason] = useState('');
  const [project, setProject] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const [toId, setToId] = useState('');
  const [cost, setCost] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!item) return;
    setKind(start);
    setQuantity('');
    setReason('');
    setProject('');
    setWarehouseId('');
    setToId('');
    setCost('');
    setNote('');
    setError(null);
    setSaving(false);
  }, [item, start]);

  if (!item) return null;

  const many = warehouses.length > 1;
  const usesWarehouse = many && kind !== 'mark' && kind !== 'unmark';
  const needsWarehouse = kind === 'transfer' || (kind === 'count' && many);
  const here = warehouseId ? item.warehouses.find((w) => w.id === warehouseId)?.onHand ?? 0 : item.onHand;
  const qty = Number(quantity);
  const held = item.projects.filter((p) => p.held > 0);
  const after =
    quantity === '' || !Number.isFinite(qty) ? null : kind === 'in' ? here + qty : kind === 'count' ? qty : kind === 'out' || kind === 'issue' || kind === 'transfer' ? here - qty : null;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (quantity === '' || !Number.isFinite(qty) || qty < 0 || (qty === 0 && kind !== 'count')) return setError('Enter the quantity.');
    if (REASONS[kind] && !reason) return setError('Choose a reason.');
    if (['issue', 'mark', 'unmark'].includes(kind) && !project.trim()) return setError('Choose the project.');
    if (needsWarehouse && !warehouseId) return setError(kind === 'transfer' ? 'Choose the warehouse the goods leave.' : 'Choose the warehouse you counted.');
    if (kind === 'transfer' && !toId) return setError('Choose the warehouse the goods go to.');
    setSaving(true);
    setError(null);
    try {
      if (kind === 'transfer') {
        await inventoryApi.initiateTransfer({ skuId: item.id, sourceWarehouseId: warehouseId, destinationWarehouseId: toId, quantity: qty, notes: note.trim() || undefined });
        onDone(`${num(qty)} ${item.unit} on the way to ${warehouses.find((w) => w.id === toId)?.name}. Mark it as received in Transfers when it arrives.`);
        return;
      }
      const res = await withStockConfirm((extra) =>
        inventoryApi.stockAction({
          skuId: item.id,
          action: kind,
          quantity: qty,
          warehouseId: usesWarehouse && warehouseId ? warehouseId : undefined,
          project: project.trim() || undefined,
          reason: reason || undefined,
          note: note.trim() || undefined,
          unitCost: kind === 'in' && cost !== '' ? Number(cost) : undefined,
          ...extra,
        }),
      );
      if (!res) return setSaving(false);
      onDone(
        kind === 'mark' ? `${num(qty)} ${item.unit} set aside for ${project}.`
          : kind === 'unmark' ? `${num(qty)} ${item.unit} released from ${project}.`
            : `${item.name}: ${num(res.data.onHand)} ${item.unit} in stock.`,
      );
    } catch (err) {
      setError(serverMessage(err, 'The stock could not be changed.'));
      setSaving(false);
    }
  };

  return (
    <AccessibleModal isOpen onClose={onClose} title="Stock in / out" subtitle={`${item.name} · ${num(item.onHand)} ${item.unit} in stock`} icon={<ArrowLeftRight size={20} className="text-crm-blue" />} isDirty={Boolean(quantity || note)} maxWidth="max-w-xl">
      <form onSubmit={save} noValidate autoComplete="off" className="space-y-4 p-4 sm:p-5">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="radiogroup" aria-label="What happened">
          {KINDS.filter(([k]) => (k === 'transfer' ? many : k === 'unmark' ? held.length > 0 : true)).map(([k, label]) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={kind === k}
              onClick={() => { setKind(k); setReason(''); setError(null); if (k === 'unmark') setProject(held[0]?.project || ''); }}
              className={`${plainBtn} ${kind === k ? 'border-crm-blue ring-1 ring-crm-blue dark:border-crm-blue' : ''}`}
            >
              {label}
            </button>
          ))}
        </div>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          {KINDS.find(([k]) => k === kind)![2]}.
          {kind === 'in' && (
            <>
              {' '}Bought with a bill?{' '}
              <button type="button" onClick={() => onNewBill(item)} className="font-semibold text-crm-blue hover:underline">Enter the bill</button>, the stock is added with it.
            </>
          )}
        </p>
        <ErrorNote>{error}</ErrorNote>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={kind === 'count' ? `Quantity counted (${item.unit})` : `Quantity (${item.unit})`}>
            <input autoFocus type="number" min={0} step="any" inputMode="decimal" value={quantity} onChange={(e) => setQuantity(e.target.value)} className={`${control} w-full`} />
          </Field>
          {REASONS[kind] && (
            <Field label="Reason">
              <select value={reason} onChange={(e) => setReason(e.target.value)} className={`${control} w-full`}>
                <option value="">Choose</option>
                {REASONS[kind]!.map((r) => <option key={r}>{r}</option>)}
              </select>
            </Field>
          )}
          {['issue', 'mark', 'unmark'].includes(kind) && (
            <Field label="Project">
              {kind === 'unmark' ? (
                <select value={project} onChange={(e) => setProject(e.target.value)} className={`${control} w-full`}>
                  {held.map((p) => <option key={p.project} value={p.project}>{p.project} ({num(p.held)})</option>)}
                </select>
              ) : (
                <ProjectSelect by="name" emptyLabel="Choose" value={project} onChange={setProject} className={`${control} w-full`} />
              )}
            </Field>
          )}
          {usesWarehouse && (
            <Field label={kind === 'transfer' ? 'From' : 'Warehouse'}>
              <select value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)} className={`${control} w-full`}>
                <option value="">{needsWarehouse ? 'Choose' : kind === 'in' ? warehouses[0].name : 'Any with stock'}</option>
                {warehouses.map((w, n) =>
                  kind === 'in' && n === 0 ? null : (
                    <option key={w.id} value={w.id}>{w.name} ({num(item.warehouses.find((x) => x.id === w.id)?.onHand ?? 0)})</option>
                  ),
                )}
              </select>
            </Field>
          )}
          {kind === 'transfer' && (
            <Field label="To">
              <select value={toId} onChange={(e) => setToId(e.target.value)} className={`${control} w-full`}>
                <option value="">Choose</option>
                {warehouses.filter((w) => w.id !== warehouseId).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
              </select>
            </Field>
          )}
          {kind === 'in' && canSeeCost && (
            <Field label="Buying price each, before GST" hint="Leave empty if you do not know it.">
              <input type="number" min={0} step="any" value={cost} onChange={(e) => setCost(e.target.value)} className={`${control} w-full`} />
            </Field>
          )}
          {kind !== 'mark' && kind !== 'unmark' && (
            <Field label="Note" wide>
              <input maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} className={`${control} w-full`} />
            </Field>
          )}
        </div>

        {after !== null && (
          <p className={`text-sm font-semibold ${after < 0 ? 'text-red-600 dark:text-red-400' : 'text-slate-800 dark:text-slate-200'}`}>
            {warehouseId ? `${warehouses.find((w) => w.id === warehouseId)?.name}: ` : ''}
            {num(here)} → {num(after)} {item.unit}
          </p>
        )}

        <div className="flex justify-end gap-2 border-t border-slate-200 pt-4 dark:border-[#2A3042]">
          <button type="button" onClick={onClose} className={plainBtn}>Cancel</button>
          <button type="submit" disabled={saving} className={mainBtn}>{saving ? 'Saving...' : 'Save'}</button>
        </div>
      </form>
    </AccessibleModal>
  );
}
