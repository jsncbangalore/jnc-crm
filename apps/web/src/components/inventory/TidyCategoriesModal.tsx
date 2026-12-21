/**
 * Inventory > More > Tidy categories: items filed under General, Uncategorized or a loose word whose name says what
 * they are (a "100nF 0805" is a Capacitor). Tick and press Save. Codes stay as they are.
 */
import React, { useEffect, useState } from 'react';
import { Tags } from 'lucide-react';
import { AccessibleModal } from '../common/AccessibleModal';
import { ErrorNote, control, mainBtn, plainBtn, serverMessage } from './inventoryUi';
import { inventoryApi } from '../../services/api';

interface Row { id: string; skuCode: string; name: string; category: string; suggested: string }

export default function TidyCategoriesModal({ isOpen, onClose, onDone }: { isOpen: boolean; onClose: () => void; onDone: (m: string) => void }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [cats, setCats] = useState<string[]>([]);
  const [pick, setPick] = useState<Record<string, string>>({});
  const [on, setOn] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!isOpen) return;
    setRows(null); setError('');
    inventoryApi.categoryFixes().then(({ data }) => {
      setRows(data.items); setCats(data.categories);
      setPick(Object.fromEntries(data.items.map((r: Row) => [r.id, r.suggested]))); setOn(Object.fromEntries(data.items.map((r: Row) => [r.id, true])));
    }).catch((e) => setError(serverMessage(e, 'The list could not be loaded.')));
  }, [isOpen]);
  const chosen = (rows || []).filter((r) => on[r.id]);
  const save = async () => {
    setBusy(true); setError('');
    try { const { data } = await inventoryApi.fixCategories(chosen.map((r) => ({ id: r.id, category: pick[r.id] }))); onDone(`${data.changed} ${data.changed === 1 ? 'category' : 'categories'} tidied.`); onClose(); } catch (e) { setError(serverMessage(e, 'They could not be saved.')); } finally { setBusy(false); }
  };
  return (
    <AccessibleModal isOpen={isOpen} onClose={onClose} title="Tidy categories" subtitle="Items whose name says what they are, filed under General, Uncategorized or a loose word." icon={<Tags size={18} />} maxWidth="max-w-3xl">
      <div className="space-y-3 p-4 sm:p-5">
        <ErrorNote>{error || null}</ErrorNote>
        {!rows ? <p className="text-sm text-slate-500">Looking</p> : !rows.length ? <p className="rounded-xl bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-900 dark:bg-emerald-500/10 dark:text-emerald-200">Every part is in its category.</p> : (
          <>
            <div className="max-h-[55vh] overflow-auto rounded-xl border border-slate-200 dark:border-[#2A3042]">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500 dark:bg-[#12151F]"><tr><th className="px-3 py-2" /><th className="px-3 py-2">Item</th><th className="hidden px-3 py-2 sm:table-cell">Now</th><th className="px-3 py-2">Change to</th></tr></thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#2A3042]">
                  {rows.map((r) => (
                    <tr key={r.id}>
                      <td className="px-3 py-2"><input type="checkbox" checked={!!on[r.id]} onChange={(e) => setOn({ ...on, [r.id]: e.target.checked })} aria-label={`Change ${r.skuCode}`} className="h-4 w-4" /></td>
                      <td className="px-3 py-2"><span className="font-mono text-xs text-slate-500">{r.skuCode}</span> <span className="font-semibold text-slate-900 dark:text-white">{r.name}</span><span className="block text-xs text-slate-500 sm:hidden">Now: {r.category}</span></td>
                      <td className="hidden px-3 py-2 text-slate-600 dark:text-slate-400 sm:table-cell">{r.category}</td>
                      <td className="px-3 py-2"><select aria-label={`Category for ${r.skuCode}`} value={pick[r.id]} onChange={(e) => setPick({ ...pick, [r.id]: e.target.value })} className={`${control} max-w-[9.5rem] sm:max-w-none`}>{cats.map((c) => <option key={c}>{c}</option>)}</select></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex justify-end gap-2"><button type="button" onClick={onClose} className={plainBtn}>Cancel</button><button type="button" disabled={busy || !chosen.length} onClick={() => void save()} className={mainBtn}>{busy ? 'Saving' : `Save ${chosen.length}`}</button></div>
          </>
        )}
      </div>
    </AccessibleModal>
  );
}
