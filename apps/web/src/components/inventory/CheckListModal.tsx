/**
 * Inventory > Check a list: upload a parts list (BOM or a buying list in Excel) and see, line by line, whether the
 * part is in the inventory (item code, category, free stock), how many are short for N boards, and what is new.
 * Nothing changes until "Add to buying list": then new items are made (codes by category) and the shortages are
 * put on the buying list. The result can be downloaded as Excel.
 */
import React, { useMemo, useRef, useState } from 'react';
import { CheckCircle2, Download, FileSpreadsheet, HelpCircle, LucideIcon, PlusCircle, ShoppingCart, SkipForward } from 'lucide-react';
import { AccessibleModal } from '../common/AccessibleModal';
import { ErrorNote, control, mainBtn, plainBtn, serverMessage } from './inventoryUi';
import { cellsFromFile, cellsFromText } from '../../utils/partsSheet';
import { BomRow, readBom } from '../../utils/bomSheet';
import { inventoryApi } from '../../services/api';
import { todayLocal } from '../../utils/billTotals';

interface Item { id: string; skuCode: string; name: string; category: string; packageType: string | null; unit: string | null; free: number; onBuyingList: number }
interface Suggestion { name: string; category: string; packageType: string }
interface Line {
  n: number; reference: string; text: string; package: string; quantity: number; needed: number; joined: number;
  status: 'found' | 'maybe' | 'choose' | 'new' | 'skipped'; why: string; optional?: boolean; item: Item | null; candidates?: Item[];
  alternatives?: { text: string; item: Item | null; suggestion: Suggestion }[]; suggestion: Suggestion; shortage: number | null;
}
interface Result { boards: number; lines: Line[]; counts: Record<string, number>; categories: string[] }
/** What a person decided for one line */
interface Pick { use: string; name: string; category: string; packageType: string; buy: string; on: boolean }

const TAG: Record<Line['status'], [string, string, LucideIcon]> = {
  found: ['In inventory', 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300', CheckCircle2],
  maybe: ['Choose', 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300', HelpCircle],
  choose: ['Choose', 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300', HelpCircle],
  new: ['New', 'bg-blue-100 text-blue-800 dark:bg-blue-500/15 dark:text-blue-300', PlusCircle],
  skipped: ['Skipped', 'bg-slate-100 text-slate-600 dark:bg-white/10 dark:text-slate-400', SkipForward],
};
const FILTERS = [['all', 'All'], ['short', 'Short'], ['choose', 'To choose'], ['new', 'New'], ['found', 'In inventory'], ['skipped', 'Skipped']] as const;
const n2 = (v: number | null | undefined) => (v === null || v === undefined ? '-' : String(Math.round(v * 100) / 100));

/** The first decision for a line: the found item, or a new item with the CRM's name */
const firstPick = (l: Line): Pick => {
  const it = l.item || (l.status === 'choose' ? l.alternatives?.find((a) => a.item)?.item : null) || null;
  const sug = l.status === 'choose' ? l.alternatives?.[0]?.suggestion || l.suggestion : l.suggestion;
  const short = it ? Math.max(0, l.needed - it.free) : l.needed;
  return { use: it ? it.id : l.status === 'maybe' || l.status === 'choose' ? '' : 'new', name: sug.name, category: sug.category, packageType: sug.packageType, buy: String(Math.round(short * 100) / 100), on: l.status !== 'skipped' && !l.optional && short > 0 };
};

export default function CheckListModal({ isOpen, onClose, onDone }: { isOpen: boolean; onClose: () => void; onDone: (message: string) => void }) {
  const [rows, setRows] = useState<BomRow[] | null>(null);
  const [boards, setBoards] = useState('1');
  const [project, setProject] = useState('');
  const [result, setResult] = useState<Result | null>(null);
  const [picks, setPicks] = useState<Record<number, Pick>>({});
  const [filter, setFilter] = useState<(typeof FILTERS)[number][0]>('all');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [paste, setPaste] = useState('');
  const file = useRef<HTMLInputElement>(null);

  const reset = () => { setRows(null); setResult(null); setPicks({}); setError(''); setPaste(''); setBoards('1'); setFilter('all'); };
  const close = () => { reset(); onClose(); };
  const read = (cells: string[][]) => {
    const r = readBom(cells);
    if (!r.rows.length) return setError('No parts were found in this list. It needs a column with the part value or name.');
    setError(''); setRows(r.rows); if (r.boards) setBoards(String(r.boards));
  };
  const fromFile = async (f?: File) => { if (!f) return; try { read(await cellsFromFile(f)); } catch { setError('This file could not be read. Use Excel (.xlsx) or CSV.'); } if (file.current) file.current.value = ''; };

  const check = async () => {
    if (!rows) return;
    const b = Number(boards);
    if (!(b >= 1)) return setError('Write how many boards or products you make (1 or more).');
    setBusy(true); setError('');
    try {
      const { data } = await inventoryApi.checkList({ rows, boards: b });
      setResult(data);
      setPicks(Object.fromEntries((data.lines as Line[]).map((l) => [l.n, firstPick(l)])));
    } catch (e) { setError(serverMessage(e, 'The list could not be checked.')); } finally { setBusy(false); }
  };

  const setPick = (n: number, patch: Partial<Pick>) => setPicks((p) => ({ ...p, [n]: { ...p[n], ...patch } }));
  const itemOf = (l: Line, id: string): Item | null => [l.item, ...(l.candidates || []), ...(l.alternatives || []).map((a) => a.item)].find((i) => i && i.id === id) || null;
  const choose = (l: Line, use: string) => {
    const it = itemOf(l, use);
    const alt = l.alternatives?.find((a) => `new:${a.text}` === use);
    const short = it ? Math.max(0, l.needed - it.free) : l.needed;
    setPick(l.n, { use: alt ? 'new' : use, ...(alt ? { name: alt.suggestion.name, category: alt.suggestion.category, packageType: alt.suggestion.packageType } : {}), buy: String(Math.round(short * 100) / 100), on: short > 0 });
  };

  const shown = useMemo(() => (result?.lines || []).filter((l) => {
    const p = picks[l.n];
    if (filter === 'all') return true;
    if (filter === 'short') return p?.on && Number(p.buy) > 0;
    if (filter === 'choose') return l.status === 'maybe' || l.status === 'choose';
    return l.status === filter;
  }), [result, picks, filter]);

  const chosen = (result?.lines || []).filter((l) => l.status !== 'skipped' && picks[l.n]?.on && Number(picks[l.n].buy) > 0);
  const undecided = chosen.filter((l) => !picks[l.n].use);
  const newOnes = chosen.filter((l) => picks[l.n].use === 'new');

  const apply = async () => {
    if (undecided.length) return setError(`Choose the item for ${undecided.length} ${undecided.length === 1 ? 'line' : 'lines'} first (marked "Choose").`);
    if (newOnes.some((l) => !picks[l.n].name.trim())) return setError('Every new item needs a name.');
    setBusy(true); setError('');
    try {
      const { data } = await inventoryApi.applyCheckedList({
        project: project.trim() || undefined, addToBuyList: true,
        lines: chosen.map((l) => { const p = picks[l.n]; return p.use === 'new' ? { create: { name: p.name.trim(), category: p.category, packageType: p.packageType || undefined }, buy: Number(p.buy) } : { skuId: p.use, buy: Number(p.buy) }; }),
      });
      onDone(`${data.addedToBuyingList} ${data.addedToBuyingList === 1 ? 'item' : 'items'} added to the buying list${data.made.length ? `; ${data.made.length} new ${data.made.length === 1 ? 'item' : 'items'} made (${data.made.slice(0, 3).map((m: any) => m.skuCode).join(', ')}${data.made.length > 3 ? '…' : ''})` : ''}.`);
      close();
    } catch (e) { setError(serverMessage(e, 'It could not be added.')); } finally { setBusy(false); }
  };

  const excel = async () => {
    if (!result) return;
    const XLSX = await import('xlsx');
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(result.lines.map((l) => {
      const p = picks[l.n]; const it = p?.use && p.use !== 'new' ? itemOf(l, p.use) : null;
      return {
        Reference: l.reference, 'From the list': l.text, Package: l.package, 'Qty per board': l.quantity, [`Needed for ${result.boards}`]: l.needed,
        Result: TAG[l.status][0], 'Item code': it?.skuCode || (p?.use === 'new' ? '(new)' : ''), 'Item in inventory': it?.name || (p?.use === 'new' ? p.name : ''),
        Category: it?.category || (p?.use === 'new' ? p.category : ''), 'Free stock': it ? it.free : '', 'Already on buying list': it ? it.onBuyingList : '', 'To buy': p?.on ? Number(p.buy) : 0, Note: l.why,
      };
    })), 'Checked list');
    XLSX.writeFile(book, `checked-list-${todayLocal()}.xlsx`);
  };

  const box = 'rounded-xl border border-slate-200 dark:border-[#2A3042]';
  return (
    <AccessibleModal isOpen={isOpen} onClose={close} title="Check a list" subtitle="Is every part of a BOM or buying list in your inventory, and how many are short?" icon={<FileSpreadsheet size={18} />} maxWidth="max-w-6xl">
      <div className="space-y-4 p-4 sm:p-5">
        {!result && (
          <>
            <div className={`${box} space-y-3 p-4`}>
              <p className="text-sm text-slate-700 dark:text-slate-300">Upload the list as you have it (Excel or CSV): a BOM with Reference, Part Value and Package, or a list with Component name, Value and Qty. Nothing changes until you press "Add to buying list".</p>
              <div className="flex flex-wrap items-center gap-2">
                <input ref={file} type="file" accept=".xlsx,.xls,.csv" className="sr-only" id="check-list-file" onChange={(e) => void fromFile(e.target.files?.[0])} />
                <label htmlFor="check-list-file" className={`${mainBtn} cursor-pointer`}><FileSpreadsheet size={15} aria-hidden="true" /> Choose a file</label>
                <span className="text-xs text-slate-500">or paste rows from Excel below</span>
              </div>
              <textarea aria-label="Paste rows from Excel" rows={4} value={paste} onChange={(e) => setPaste(e.target.value)} onBlur={() => paste.trim() && read(cellsFromText(paste))} placeholder="Reference	Qty	Part Value	Package" className={`${control} w-full font-mono text-xs`} />
            </div>
            {rows && (
              <div className={`${box} flex flex-wrap items-end gap-3 p-4`}>
                <p className="w-full text-sm font-semibold text-slate-900 dark:text-white">{rows.length} lines read.</p>
                <label className="text-sm text-slate-700 dark:text-slate-300">Boards / products to make<input type="number" min={1} value={boards} onChange={(e) => setBoards(e.target.value)} className={`${control} mt-1 block w-32`} /></label>
                <label className="text-sm text-slate-700 dark:text-slate-300">For project (not needed)<input value={project} maxLength={120} onChange={(e) => setProject(e.target.value)} placeholder="For example: PAS node V60" className={`${control} mt-1 block w-64`} /></label>
                <button type="button" disabled={busy} onClick={() => void check()} className={`${mainBtn} ml-auto`}>{busy ? 'Checking' : 'Check the list'}</button>
              </div>
            )}
          </>
        )}

        {result && (
          <>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="font-semibold text-slate-900 dark:text-white">{result.lines.length} parts for {result.boards} {result.boards === 1 ? 'board' : 'boards'}:</span>
              {(['found', 'choose', 'new', 'skipped'] as const).map((s) => { const c = s === 'choose' ? (result.counts.maybe || 0) + (result.counts.choose || 0) : result.counts[s] || 0; return c ? <span key={s} className={`rounded-full px-2 py-0.5 text-xs font-bold ${TAG[s][1]}`}>{c} {TAG[s][0].toLowerCase()}</span> : null; })}
              <button type="button" onClick={() => void excel()} className={`${plainBtn} ml-auto`}><Download size={14} aria-hidden="true" /> Excel</button>
              <button type="button" onClick={reset} className={plainBtn}>Another list</button>
            </div>
            <div className="flex flex-wrap gap-1" role="group" aria-label="Show">
              {FILTERS.map(([k, l]) => <button key={k} type="button" aria-pressed={filter === k} onClick={() => setFilter(k)} className={`rounded-full px-3 py-1 text-xs font-bold ${filter === k ? 'bg-crm-blue text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-white/5 dark:text-slate-300'}`}>{l}</button>)}
            </div>
            <div className={`${box} max-h-[55vh] overflow-auto`}>
              <table className="w-full min-w-[900px] text-sm">
                <thead className="sticky top-0 bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500 dark:bg-[#12151F]">
                  <tr><th className="px-3 py-2">From your list</th><th className="px-3 py-2">In inventory</th><th className="px-3 py-2 text-right">Needed</th><th className="px-3 py-2 text-right">Free</th><th className="px-3 py-2 text-right">To buy</th></tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#2A3042]">
                  {shown.map((l) => {
                    const p = picks[l.n]; const T = TAG[l.status]; const Icon = T[2]; const it = p?.use && p.use !== 'new' ? itemOf(l, p.use) : null;
                    return (
                      <tr key={l.n} className="align-top">
                        <td className="px-3 py-2">
                          <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-bold ${T[1]}`}><Icon size={12} /> {T[0]}</span>
                          <p className="mt-1 font-semibold text-slate-900 dark:text-white">{l.text}{l.package ? <span className="font-normal text-slate-500"> · {l.package}</span> : null}</p>
                          {l.reference && <p className="text-xs text-slate-500">{l.reference}{l.joined ? ` (${l.joined} lines joined: same part)` : ''}</p>}
                          <p className="text-xs text-slate-500">{l.why}</p>
                        </td>
                        <td className="px-3 py-2">
                          {l.status === 'skipped' ? <span className="text-slate-500">-</span> : (
                            <>
                              {(l.status === 'maybe' || l.status === 'choose' || l.status === 'new') && (
                                <select aria-label={`Item for ${l.text}`} value={p.use.startsWith('new') ? 'new' : p.use} onChange={(e) => choose(l, e.target.value)} className={`${control} mb-1 w-full`}>
                                  {!p.use && <option value="">Choose…</option>}
                                  {(l.candidates || []).map((c) => <option key={c.id} value={c.id}>{c.skuCode} · {c.name}</option>)}
                                  {(l.alternatives || []).map((a) => a.item ? <option key={a.text} value={a.item.id}>{a.text}: {a.item.skuCode} · {a.item.name}</option> : <option key={a.text} value={`new:${a.text}`}>{a.text}: new item</option>)}
                                  <option value="new">New item</option>
                                </select>
                              )}
                              {it && <p><span className="font-mono text-xs text-slate-500">{it.skuCode}</span> <span className="font-semibold text-slate-900 dark:text-white">{it.name}</span><br /><span className="text-xs text-slate-500">{it.category}{it.packageType ? ` · ${it.packageType}` : ''}{it.onBuyingList ? ` · ${n2(it.onBuyingList)} already on the buying list` : ''}</span></p>}
                              {p.use === 'new' && (
                                <div className="grid gap-1 sm:grid-cols-[1fr_130px_80px]">
                                  <input aria-label={`New item name for ${l.text}`} value={p.name} maxLength={200} onChange={(e) => setPick(l.n, { name: e.target.value })} className={control} />
                                  <select aria-label={`Category for ${l.text}`} value={p.category} onChange={(e) => setPick(l.n, { category: e.target.value })} className={control}>{result.categories.map((c) => <option key={c}>{c}</option>)}</select>
                                  <input aria-label={`Package for ${l.text}`} value={p.packageType} maxLength={60} onChange={(e) => setPick(l.n, { packageType: e.target.value })} placeholder="Package" className={control} />
                                </div>
                              )}
                            </>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums text-slate-900 dark:text-white">{n2(l.needed)}<br /><span className="text-xs text-slate-500">{n2(l.quantity)} each</span></td>
                        <td className="px-3 py-2 text-right tabular-nums text-slate-700 dark:text-slate-300">{it ? n2(it.free) : '-'}</td>
                        <td className="px-3 py-2 text-right">
                          {l.status !== 'skipped' && (
                            <label className="inline-flex items-center gap-2">
                              <input type="checkbox" checked={p.on} onChange={(e) => setPick(l.n, { on: e.target.checked })} aria-label={`Buy ${l.text}`} className="h-4 w-4" />
                              <input type="number" min={0} value={p.buy} onChange={(e) => setPick(l.n, { buy: e.target.value })} aria-label={`How many to buy of ${l.text}`} className={`${control} w-24 text-right`} />
                            </label>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-center gap-3 border-t border-slate-200 pt-3 dark:border-[#2A3042]">
              <p className="text-sm text-slate-700 dark:text-slate-300">{chosen.length} {chosen.length === 1 ? 'line' : 'lines'} to buy{newOnes.length ? `, ${newOnes.length} new ${newOnes.length === 1 ? 'item' : 'items'} will be made` : ''}{undecided.length ? ` · ${undecided.length} still to choose` : ''}.</p>
              <button type="button" onClick={close} className={`${plainBtn} ml-auto`}>Close</button>
              <button type="button" disabled={busy || !chosen.length} onClick={() => void apply()} className={mainBtn}><ShoppingCart size={15} aria-hidden="true" /> {busy ? 'Adding' : 'Add to buying list'}</button>
            </div>
          </>
        )}
        <ErrorNote>{error || null}</ErrorNote>
      </div>
    </AccessibleModal>
  );
}
