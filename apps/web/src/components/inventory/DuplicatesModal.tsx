/**
 * Inventory > More > Possible duplicates: items that are most likely the same part. Keep one, merge the others:
 * stock, history, papers, parts lists and the buying list move to the kept item. Admins, sub-admins and the
 * inventory manager can merge; others only see the list.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { Copy, Merge } from 'lucide-react';
import { AccessibleModal } from '../common/AccessibleModal';
import { askConfirm } from '../common/ConfirmDialog';
import { ErrorNote, mainBtn, serverMessage } from './inventoryUi';
import { inventoryApi } from '../../services/api';

interface Item { id: string; skuCode: string; name: string; category: string; packageType: string | null; stock: number; movements: number; onPapers: number }
interface Group { why: string; items: Item[] }

export default function DuplicatesModal({ isOpen, onClose, onDone }: { isOpen: boolean; onClose: () => void; onDone: (m: string) => void }) {
  const [data, setData] = useState<{ groups: Group[]; mayMerge: boolean } | null>(null);
  const [keep, setKeep] = useState<Record<number, string>>({});
  const [take, setTake] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(-1);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    inventoryApi.findDuplicates().then((r) => {
      setData(r.data);
      setKeep(Object.fromEntries((r.data.groups as Group[]).map((g, i) => [i, g.items[0].id])));
      setTake(Object.fromEntries((r.data.groups as Group[]).flatMap((g) => g.items.map((it) => [it.id, true]))));
    }).catch((e) => setError(serverMessage(e, 'The list could not be loaded.')));
  }, []);
  useEffect(() => { if (isOpen) load(); }, [isOpen, load]);

  const merge = async (g: Group, i: number) => {
    const k = g.items.find((it) => it.id === keep[i])!;
    const others = g.items.filter((it) => it.id !== k.id && take[it.id]);
    if (!others.length) return setError('Tick at least one item to merge.');
    if (!(await askConfirm({ title: `Merge into ${k.skuCode}?`, text: `${others.map((o) => `${o.skuCode} ${o.name}`).join(', ')} will be merged into ${k.skuCode} ${k.name}. Their stock, history, papers, parts lists and buying list move to it, and they are removed. This cannot be undone.`, yes: 'Merge', danger: true }))) return;
    setBusy(i); setError('');
    try { const { data: r } = await inventoryApi.mergeItems(k.id, others.map((o) => o.id)); onDone(`${r.merged} ${r.merged === 1 ? 'item' : 'items'} merged into ${r.kept.skuCode} ${r.kept.name}.`); load(); } catch (e) { setError(serverMessage(e, 'They could not be merged.')); } finally { setBusy(-1); }
  };

  return (
    <AccessibleModal isOpen={isOpen} onClose={onClose} title="Possible duplicates" subtitle="Items that are most likely the same part, written in another way." icon={<Copy size={18} />} maxWidth="max-w-4xl">
      <div className="space-y-4 p-4 sm:p-5">
        <ErrorNote>{error || null}</ErrorNote>
        {!data ? <p className="text-sm text-slate-500">Looking</p> : !data.groups.length ? <p className="rounded-xl bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-900 dark:bg-emerald-500/10 dark:text-emerald-200">No duplicates found.</p> : (
          <>
            <p className="text-sm text-slate-700 dark:text-slate-300">{data.groups.length} {data.groups.length === 1 ? 'group' : 'groups'}. {data.mayMerge ? 'Choose the item to keep (the most used one is chosen), tick the ones to merge into it, and press Merge.' : 'Only an administrator or inventory manager can merge them.'}</p>
            {data.groups.map((g, i) => (
              <section key={g.items.map((x) => x.id).join()} className="rounded-xl border border-slate-200 p-3 dark:border-[#2A3042]" aria-label={`Group ${i + 1}`}>
                <p className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">{g.why}</p>
                <ul className="space-y-1">
                  {g.items.map((it) => (
                    <li key={it.id} className="flex flex-wrap items-center gap-3 text-sm">
                      <label className="inline-flex items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-300"><input type="radio" name={`keep-${i}`} checked={keep[i] === it.id} onChange={() => setKeep({ ...keep, [i]: it.id })} disabled={!data.mayMerge} aria-label={`Keep ${it.skuCode}`} /> Keep</label>
                      {keep[i] !== it.id && <label className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-300"><input type="checkbox" checked={!!take[it.id]} onChange={(e) => setTake({ ...take, [it.id]: e.target.checked })} disabled={!data.mayMerge} aria-label={`Merge ${it.skuCode}`} /> Merge</label>}
                      <span className="font-mono text-xs text-slate-500">{it.skuCode}</span>
                      <span className="font-semibold text-slate-900 dark:text-white">{it.name}</span>
                      <span className="text-xs text-slate-500">{it.category}{it.packageType ? ` · ${it.packageType}` : ''} · stock {it.stock} · used {it.movements + it.onPapers}×</span>
                    </li>
                  ))}
                </ul>
                {data.mayMerge && <div className="mt-2 flex justify-end"><button type="button" disabled={busy === i} onClick={() => void merge(g, i)} className={mainBtn}><Merge size={15} aria-hidden="true" /> {busy === i ? 'Merging' : 'Merge'}</button></div>}
              </section>
            ))}
          </>
        )}
      </div>
    </AccessibleModal>
  );
}
