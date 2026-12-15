/** Inventory > Project items: what a project builds, how many, and which items must be bought for it. */
import React, { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Download, Plus } from 'lucide-react';
import { projectItemsApi } from '../../services/api';
import { askConfirm } from '../common/ConfirmDialog';
import { Empty, ErrorNote, Loading, control, countOf, mainBtn, num, plainBtn, serverMessage, tableBox, tbodyCls, theadCls } from './inventoryUi';
import { soft } from './PartLines';
import { BuiltProduct, ProjectDetail, ProjectItemsForm, ProjectRow, writeSheet } from './ProjectItemsForm';

interface Props {
  canManage: boolean;
  projectId: string;
  onProject: (id: string) => void;
  /** The buying list or the items changed */
  onChanged: (message: string) => void;
  onBuyList: () => void;
}

const late = 'font-bold text-red-700 dark:text-red-300';
const titleOf = (p: { name: string }) => p.name || 'Other items';
const sumUp = (p: BuiltProduct) => p.items.filter((i) => (i.toBuy || 0) > 0).length;

export function ProjectItemsTab({ canManage, projectId, onProject, onChanged, onBuyList }: Props) {
  const [list, setList] = useState<{ projects: ProjectRow[]; customers: { id: string; name: string }[] | null } | null>(null);
  const [detail, setDetail] = useState<ProjectDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [bought, setBought] = useState(false);
  /** null = closed, 'new' = a new product, or the product that is changed */
  const [form, setForm] = useState<'new' | BuiltProduct | null>(null);

  const load = useCallback(async () => {
    try {
      const { data } = await projectItemsApi.list();
      setList(data);
      setError(null);
    } catch (err) {
      setError(serverMessage(err, 'The projects could not be loaded.'));
    }
  }, []);
  const loadOne = useCallback(async (id: string) => {
    try {
      const { data } = await projectItemsApi.get(id);
      setDetail(data);
      setError(null);
    } catch (err) {
      setDetail(null);
      setError(serverMessage(err, 'The project could not be loaded.'));
    }
  }, []);
  useEffect(() => void load(), [load]);
  useEffect(() => {
    setDetail(null);
    setBought(false);
    if (projectId) void loadOne(projectId);
  }, [projectId, loadOne]);

  const saved = (id: string, message: string) => {
    setForm(null);
    setBought(false);
    onChanged(message);
    void load();
    if (id === projectId) void loadOne(id);
    else onProject(id);
  };

  const buy = async () => {
    setBusy(true);
    try {
      const { data } = await projectItemsApi.buy(projectId);
      onChanged(`${countOf(data.count, 'item')} put on the buying list.`);
      setBought(true);
      await loadOne(projectId);
    } catch (err) {
      setError(serverMessage(err, 'The buying list could not be changed.'));
    }
    setBusy(false);
  };
  const remove = async (p: BuiltProduct) => {
    if (!(await askConfirm({ title: `Remove ${titleOf(p)}?`, text: 'Its items are taken off this project. Your stock and the buying list stay as they are.', yes: 'Remove', danger: true }))) return;
    try {
      await projectItemsApi.remove(projectId, p.name);
      onChanged(`${titleOf(p)} removed.`);
      void load();
      await loadOne(projectId);
    } catch (err) {
      setError(serverMessage(err, 'It could not be removed.'));
    }
  };

  const formBox = form && (
    <ProjectItemsForm
      start={form === 'new' ? null : form} project={projectId ? detail : null} projects={list?.projects || []} customers={list?.customers || null}
      onClose={() => setForm(null)} onSaved={saved}
    />
  );

  if (projectId) {
    const toBuy = detail ? detail.products.reduce((n, p) => n + sumUp(p), 0) : 0;
    return (
      <div className="space-y-4">
        <button type="button" onClick={() => onProject('')} className="inline-flex items-center gap-1.5 text-sm font-semibold text-crm-blue hover:underline"><ArrowLeft size={15} aria-hidden="true" /> All projects</button>
        <ErrorNote>{error}</ErrorNote>
        {!detail ? (
          !error && <Loading label="Loading the project..." />
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <h2 className="break-words text-lg font-bold text-slate-950 dark:text-white">{detail.name}</h2>
                <p className={`text-sm ${soft}`}>{[detail.customer?.name, toBuy ? `${countOf(toBuy, 'item')} to buy` : detail.products.length ? 'Nothing to buy' : ''].filter(Boolean).join(' · ')}</p>
              </div>
              {canManage && !detail.archived && (
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => setForm('new')} className={plainBtn}><Plus size={15} aria-hidden="true" /> Add product</button>
                  {toBuy > 0 && <button type="button" disabled={busy} onClick={() => void buy()} className={mainBtn}>{busy ? 'Saving' : 'Put on buying list'}</button>}
                </div>
              )}
            </div>
            {bought && <p className="text-sm text-slate-800 dark:text-slate-200">The missing items are on the buying list. <button type="button" onClick={onBuyList} className="font-bold text-crm-blue hover:underline">Open the buying list</button></p>}
            {!detail.products.length && <Empty title="No products yet" text="Add the product you want to build for this project." />}
            {detail.products.map((p) => (
              <section key={p.name} className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="min-w-0 break-words font-bold text-slate-900 dark:text-white">{titleOf(p)} <span className={`font-semibold ${soft}`}>· build {num(p.count)}</span></h3>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={() => void writeSheet(`${detail.name} ${titleOf(p)}`, p.items.map((i) => ({ item: i.name, code: i.skuCode, quantity: i.forOne, note: i.note || '' }))).catch(() => setError('The Excel file could not be made.'))} className={plainBtn}><Download size={15} aria-hidden="true" /> Excel</button>
                    {canManage && !detail.archived && <button type="button" onClick={() => setForm(p)} className={plainBtn}>Change</button>}
                    {canManage && !detail.archived && <button type="button" onClick={() => void remove(p)} className={plainBtn}>Remove</button>}
                  </div>
                </div>
                {/* Phone: cards */}
                <ul className="space-y-2 md:hidden">
                  {p.items.map((i) => (
                    <li key={i.skuId} className="rounded-xl border border-slate-200 bg-white p-3 text-sm text-slate-900 dark:border-[#2A3042] dark:bg-[#141722] dark:text-slate-100">
                      <p className="break-words font-semibold">{i.name}{i.deleted && <span className={late}> (deleted item)</span>}</p>
                      {i.note && <p className={`break-words text-xs ${soft}`}>{i.note}</p>}
                      <dl className="mt-2 grid grid-cols-3 gap-2 tabular-nums">
                        {([['For 1', num(i.forOne)], [`For ${num(p.count)}`, num(i.needed)], ['To buy', i.toBuy === null ? '-' : num(i.toBuy)], ['Free stock', i.free === null ? '-' : num(i.free)], ['Project has', i.have === null ? '-' : num(i.have)]] as [string, string][]).map(([k, v]) => (
                          <div key={k}><dt className={`text-xs ${soft}`}>{k}</dt><dd className={k === 'To buy' && (i.toBuy || 0) > 0 ? late : 'font-semibold'}>{v}</dd></div>
                        ))}
                      </dl>
                    </li>
                  ))}
                </ul>
                {/* Computer: table */}
                <div className={`hidden md:block ${tableBox}`}>
                  <table className="w-full text-sm">
                    <thead className={theadCls}>
                      <tr>
                        <th className="px-3 py-2.5">Item</th>
                        {['For 1', `For ${num(p.count)}`, 'Project has', 'Free stock', 'To buy'].map((h) => <th key={h} className="whitespace-nowrap px-3 py-2.5 text-right">{h}</th>)}
                      </tr>
                    </thead>
                    <tbody className={tbodyCls}>
                      {p.items.map((i) => (
                        <tr key={i.skuId}>
                          <td className="px-3 py-2.5">
                            <span className="break-words font-semibold">{i.name}</span>{i.deleted && <span className={late}> (deleted item)</span>}
                            <span className={`block text-xs ${soft}`}>{[i.skuCode, i.isService && 'service', i.note].filter(Boolean).join(' · ')}</span>
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums">{num(i.forOne)}</td>
                          <td className="whitespace-nowrap px-3 py-2.5 text-right font-semibold tabular-nums">{num(i.needed)} {i.unit}</td>
                          <td className="px-3 py-2.5 text-right tabular-nums">{i.have === null ? '-' : num(i.have)}</td>
                          <td className="px-3 py-2.5 text-right tabular-nums">{i.free === null ? '-' : num(i.free)}</td>
                          <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums">
                            <span className={(i.toBuy || 0) > 0 ? late : ''}>{i.toBuy === null ? '-' : num(i.toBuy)}</span>
                            {(i.toBuy || 0) > 0 && i.buying > 0 && <span className={`block text-xs ${soft}`}>{num(i.buying)} on buying list</span>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            ))}
          </>
        )}
        {formBox}
      </div>
    );
  }

  if (!list) return error ? <ErrorNote>{error}</ErrorNote> : <Loading label="Loading projects..." />;
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const withItems = list.projects.filter((p) => p.items > 0 || p.products.length > 0);
  const shown = withItems.filter((p) => words.every((w) => `${p.name} ${p.customer?.name || ''} ${p.products.map((x) => x.name).join(' ')}`.toLowerCase().includes(w)));
  return (
    <div className="space-y-4">
      <ErrorNote>{error}</ErrorNote>
      {!withItems.length ? (
        <Empty title="No project items yet" text="Choose a project, say how many you want to build, and list the items for one. You then see what must be bought.">
          {canManage && <button type="button" onClick={() => setForm('new')} className={mainBtn}><Plus size={15} aria-hidden="true" /> New project list</button>}
        </Empty>
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            <input aria-label="Search projects" placeholder="Project, customer or product" value={search} onChange={(e) => setSearch(e.target.value)} className={`${control} min-w-[200px] flex-1`} />
            {canManage && <button type="button" onClick={() => setForm('new')} className={mainBtn}><Plus size={15} aria-hidden="true" /> New project list</button>}
          </div>
          {!shown.length && <Empty title="No projects match" />}
          <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {shown.map((p) => (
              <li key={p.id}>
                <button type="button" onClick={() => onProject(p.id)} className="h-full w-full rounded-xl border border-slate-200 bg-white p-4 text-left hover:border-crm-blue dark:border-[#2A3042] dark:bg-[#181B26] dark:hover:border-crm-blue">
                  <span className="block break-words font-bold text-slate-950 dark:text-white">{p.name}</span>
                  {p.customer && <span className={`block text-sm ${soft}`}>{p.customer.name}</span>}
                  <span className="mt-2 block text-sm text-slate-800 dark:text-slate-200">{p.products.slice(0, 3).map((x) => `${x.name} × ${num(x.quantity)}`).join(', ')}{p.products.length > 3 && ` and ${p.products.length - 3} more`}</span>
                  <span className={`block text-sm ${soft}`}>{countOf(p.items, 'item')}</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      {formBox}
    </div>
  );
}
