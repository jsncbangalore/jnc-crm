/** Components tab of a project: what is needed, set aside, used and missing. */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Pencil, Trash2 } from 'lucide-react';
import { projectsApi } from '../../services/api';
import { askConfirm } from '../common/ConfirmDialog';
import { Empty, ErrorNote, Loading, countOf, mainBtn, num, plainBtn, serverMessage, tableBox, tbodyCls, theadCls } from '../inventory/inventoryUi';
import { soft } from '../inventory/PartLines';
import { AddComponentsModal, AddHow, ChangeComponentModal, MoveKind, MoveStockModal, Part } from './ComponentDialogs';

const lateText = 'font-bold text-red-700 dark:text-red-300';
const dash = (n: number | null) => (n === null ? '-' : num(n));

interface ListData {
  rows: Part[];
  /** Goods set aside or used for this project that are not on the list */
  notListed: { skuId: string; skuCode: string; name: string; unit: string; held: number; used: number }[];
  can: { edit: boolean; seeStock: boolean; moveStock: boolean };
}

/** A button that opens a short list of actions */
function Menu({ label, main, options }: { label: string; main?: boolean; options: { label: string; run: () => void }[] }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative" onBlur={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setOpen(false)} onKeyDown={(e) => e.key === 'Escape' && setOpen(false)}>
      <button type="button" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)} className={main ? mainBtn : plainBtn}>{label} <ChevronDown size={14} aria-hidden="true" /></button>
      {open && (
        <div role="menu" className="absolute left-0 z-30 mt-1 w-56 overflow-hidden rounded-lg border border-slate-200 bg-white py-1 shadow-xl dark:border-[#2A3042] dark:bg-[#181B26]">
          {options.map((o) => (
            <button key={o.label} type="button" role="menuitem" onClick={() => { setOpen(false); o.run(); }} className="block w-full px-3 py-2 text-left text-sm text-slate-800 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-white/5">{o.label}</button>
          ))}
        </div>
      )}
    </div>
  );
}

export function ProjectComponents({ projectId, projectName, onCount }: { projectId: string; projectName: string; onCount: () => void }) {
  const [data, setData] = useState<ListData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [add, setAdd] = useState<AddHow | null>(null);
  const [edit, setEdit] = useState<Part | null>(null);
  const [move, setMove] = useState<MoveKind | null>(null);
  const known = useRef<number | null>(null);

  const load = useCallback(async () => {
    try {
      const { data: fresh } = await projectsApi.parts(projectId);
      setData(fresh);
      setError(null);
      // The number on the tab follows the list
      if (known.current !== null && known.current !== fresh.rows.length) onCount();
      known.current = fresh.rows.length;
    } catch (err) {
      setError(serverMessage(err, 'The components could not be loaded.'));
    }
    // onCount only reloads the project around this tab
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);
  useEffect(() => void load(), [load]);

  const groups = useMemo(() => {
    const map = new Map<string, Part[]>();
    for (const r of data?.rows || []) map.set(r.group.toLowerCase(), [...(map.get(r.group.toLowerCase()) || []), r]);
    return [...map.values()];
  }, [data]);

  if (!data) return error ? <ErrorNote>{error}</ErrorNote> : <Loading label="Loading components" />;
  const { rows, can, notListed } = data;
  const short = rows.filter((r) => (r.missing || 0) > 0);
  const groupNames = [...new Set(rows.map((r) => r.group).filter(Boolean))];
  const columns = 4 + (can.seeStock ? 2 : 0) + (can.edit ? 1 : 0);

  const done = (message: string) => {
    setAdd(null);
    setEdit(null);
    setMove(null);
    setNotice(message);
    void load();
  };
  const remove = async (p: Part) => {
    const text = p.held || p.used ? `${[p.held ? `${num(p.held)} set aside` : '', p.used ? `${num(p.used)} used` : ''].filter(Boolean).join(' and ')}. This only changes the list, not the stock.` : undefined;
    if (!(await askConfirm({ title: `Take ${p.name} off the list?`, text, yes: 'Take off' }))) return;
    try {
      await projectsApi.removeParts(projectId, [p.id]);
      done(`${p.name} taken off the list.`);
    } catch (err) {
      setError(serverMessage(err, 'It could not be taken off.'));
    }
  };
  const buy = async () => {
    setBusy(true);
    try {
      const res = await projectsApi.buyMissing(projectId);
      done(`${countOf(res.data.count, 'missing item')} put on the buying list.`);
    } catch (err) {
      setError(serverMessage(err, 'The buying list could not be changed.'));
    }
    setBusy(false);
  };
  const addNotListed = async () => {
    setBusy(true);
    try {
      await projectsApi.addParts(projectId, notListed.map((g) => ({ skuId: g.skuId, quantity: g.held + g.used })));
      done(`${countOf(notListed.length, 'component')} added to the list.`);
    } catch (err) {
      setError(serverMessage(err, 'The components could not be added.'));
    }
    setBusy(false);
  };
  const download = async () => {
    try {
      const XLSX = await import('xlsx');
      const book = XLSX.utils.book_new();
      // The first headings are the ones the import reads, so the file can be changed and imported again
      const sheet = XLSX.utils.json_to_sheet(
        rows.map((r) => ({
          'Item code': r.skuCode, Name: r.name, Quantity: r.needed, Group: r.group, Unit: r.unit, 'Set aside': r.held ?? '', Used: r.used ?? '',
          ...(can.seeStock ? { 'Free stock': r.free ?? '', Missing: r.missing ?? '' } : {}),
        })),
      );
      XLSX.utils.book_append_sheet(book, sheet, 'Components');
      XLSX.writeFile(book, `${projectName.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'project'}-components.xlsx`);
    } catch (err) {
      setError(serverMessage(err, 'The Excel file could not be made.'));
    }
  };

  const addOptions = [
    { label: 'Add components', run: () => setAdd('items') },
    { label: 'Add from a product', run: () => setAdd('product') },
    { label: 'Copy from another project', run: () => setAdd('project') },
    { label: 'Import from Excel', run: () => setAdd('excel') },
  ];
  const buttons = (r: Part) => (
    <span className="flex justify-end">
      <button type="button" onClick={() => setEdit(r)} aria-label={`Change ${r.name}`} className="p-1.5 text-slate-600 hover:text-crm-blue dark:text-slate-300"><Pencil size={14} /></button>
      <button type="button" onClick={() => void remove(r)} aria-label={`Take ${r.name} off the list`} className="p-1.5 text-slate-600 hover:text-red-600 dark:text-slate-300"><Trash2 size={14} /></button>
    </span>
  );
  const missing = (r: Part) => (
    <>
      <span className={r.missing ? lateText : ''}>{dash(r.missing)}</span>
      {Boolean(r.missing && r.buying) && <span className={`block text-xs ${soft}`}>{num(r.buying)} on buying list</span>}
    </>
  );

  return (
    <div className="space-y-3">
      {rows.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {can.edit && <Menu label="Add" main options={addOptions} />}
          {can.moveStock && <button type="button" onClick={() => setMove('mark')} className={plainBtn}>Set aside</button>}
          {can.moveStock && <button type="button" onClick={() => setMove('issue')} className={plainBtn}>Use</button>}
          {can.moveStock && short.length > 0 && <button type="button" disabled={busy} onClick={() => void buy()} className={plainBtn}>Put missing on buying list</button>}
          <Menu
            label="More"
            options={[
              ...(can.moveStock ? [{ label: 'Give back what is set aside', run: () => setMove('unmark') }, { label: 'Return used goods to stock', run: () => setMove('return') }] : []),
              { label: 'Download Excel', run: () => void download() },
            ]}
          />
          {can.seeStock && <p className="ml-auto text-sm font-semibold text-slate-800 dark:text-slate-200">{short.length ? `${countOf(short.length, 'line')} of ${num(rows.length)} missing stock` : 'Nothing is missing'}</p>}
        </div>
      )}
      <ErrorNote>{error}</ErrorNote>
      {notice && <p role="status" className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm text-emerald-900 dark:border-emerald-500/40 dark:bg-emerald-500/10 dark:text-emerald-200">{notice}</p>}

      {!rows.length ? (
        <Empty title="No components yet" text="List what this project needs. The page then shows what is set aside, used and missing.">
          {can.edit && <Menu label="Add" main options={addOptions} />}
        </Empty>
      ) : (
        <>
          {/* Phone: cards */}
          <div className="space-y-4 md:hidden">
            {groups.map((g) => (
              <section key={g[0].group}>
                {(g[0].group || groups.length > 1) && <h3 className="mb-1 text-sm font-bold text-slate-900 dark:text-white">{g[0].group || 'No group'}</h3>}
                <ul className="space-y-2">
                  {g.map((r) => (
                    <li key={r.id} className="rounded-xl border border-slate-200 bg-white p-3 text-sm text-slate-900 dark:border-[#2A3042] dark:bg-[#141722] dark:text-slate-100">
                      <div className="flex items-start justify-between gap-2">
                        <span className="min-w-0 break-words font-semibold">{r.name}<span className={`block text-xs font-normal ${soft}`}>{r.skuCode}</span></span>
                        {can.edit && buttons(r)}
                      </div>
                      <dl className="mt-2 grid grid-cols-3 gap-2 tabular-nums">
                        {([['Needed', num(r.needed)], ['Set aside', dash(r.held)], ['Used', dash(r.used)], ...(can.seeStock ? [['Free stock', dash(r.free)], ['Missing', missing(r)]] : [])] as [string, React.ReactNode][]).map(([k, v]) => (
                          <div key={k}><dt className={`text-xs ${soft}`}>{k}</dt><dd className="font-semibold">{v}</dd></div>
                        ))}
                      </dl>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>

          {/* Computer: table */}
          <div className={`hidden md:block ${tableBox}`}>
            <table className="w-full text-sm">
              <thead className={theadCls}>
                <tr>
                  <th className="px-3 py-2.5">Component</th>
                  <th className="px-3 py-2.5 text-right">Needed</th>
                  <th className="px-3 py-2.5 text-right">Set aside</th>
                  <th className="px-3 py-2.5 text-right">Used</th>
                  {can.seeStock && <th className="px-3 py-2.5 text-right">Free stock</th>}
                  {can.seeStock && <th className="px-3 py-2.5 text-right">Missing</th>}
                  {can.edit && <th className="w-20"><span className="sr-only">Actions</span></th>}
                </tr>
              </thead>
              {groups.map((g) => (
                <tbody key={g[0].group} className={tbodyCls}>
                  {(g[0].group || groups.length > 1) && (
                    <tr className="bg-slate-50 dark:bg-[#181B26]"><th colSpan={columns} scope="colgroup" className="px-3 py-2 text-left text-sm font-bold">{g[0].group || 'No group'}</th></tr>
                  )}
                  {g.map((r) => (
                    <tr key={r.id}>
                      <td className="px-3 py-2.5">
                        <span className="break-words font-semibold">{r.name}</span>
                        {r.deleted && <span className={lateText}> (deleted item)</span>}
                        <span className={`block text-xs ${soft}`}>{r.skuCode}{r.isService && ' · service'}</span>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right font-semibold tabular-nums">{num(r.needed)} {r.unit}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{dash(r.held)}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{dash(r.used)}</td>
                      {can.seeStock && <td className="px-3 py-2.5 text-right tabular-nums">{dash(r.free)}</td>}
                      {can.seeStock && <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums">{missing(r)}</td>}
                      {can.edit && <td className="px-2 py-2.5">{buttons(r)}</td>}
                    </tr>
                  ))}
                </tbody>
              ))}
            </table>
          </div>
        </>
      )}

      {notListed.length > 0 && (
        <section className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-900 dark:border-[#2A3042] dark:bg-[#141722] dark:text-slate-100">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-bold">Set aside or used here, but not on the list</h3>
            {can.edit && <button type="button" disabled={busy} onClick={() => void addNotListed()} className={plainBtn}>Add to the list</button>}
          </div>
          <ul className="mt-2 divide-y divide-slate-100 dark:divide-[#2A3042]">
            {notListed.map((g) => (
              <li key={g.skuId} className="flex flex-wrap justify-between gap-x-4 py-1.5">
                <span className="min-w-0 break-words">{g.name} <span className={`text-xs ${soft}`}>{g.skuCode}</span></span>
                <span className="tabular-nums">{[g.held > 0 && `${num(g.held)} set aside`, g.used > 0 && `${num(g.used)} used`].filter(Boolean).join(', ')} <span className={soft}>{g.unit}</span></span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <AddComponentsModal projectId={projectId} how={add} groups={groupNames} onClose={() => setAdd(null)} onDone={done} />
      <ChangeComponentModal projectId={projectId} part={edit} groups={groupNames} onClose={() => setEdit(null)} onDone={done} />
      <MoveStockModal projectId={projectId} kind={move} rows={rows} onClose={() => setMove(null)} onDone={done} />
    </div>
  );
}
