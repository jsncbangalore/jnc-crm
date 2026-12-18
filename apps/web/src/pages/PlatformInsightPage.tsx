/**
 * The analysis page behind one number of the platform Home page (/platform/insights/:metric):
 * what it means, now and before, a chart over time, how it splits up, the list behind it, and what to do next.
 */
import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowDownRight, ArrowRight, ArrowUpRight, Info, Minus } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { PageHeader } from '../components/platform/PageHeader';
import { useCompanyPanel } from '../components/platform/CompanyPanel';
import { control, plainBtn } from '../components/inventory/inventoryUi';
import { serverMessage } from '../utils/billTotals';
import { useTheme } from '../contexts/ThemeContext';
import api from '../services/api';

interface Row { label: string; value: number; companyId?: string }
interface Insight {
  key: string; title: string; explain: string[];
  count: { now: number; before: number | null; beforeLabel: string; better: 'up' | 'down' };
  trend: { title: string; points: { label: string; value: number }[] };
  breakdowns: { title: string; rows: Row[] }[];
  table: { title: string; columns: { key: string; label: string; right?: boolean }[]; rows: { companyId?: string; link?: string; cells: Record<string, string | number> }[] };
  actions: { label: string; to: string }[];
}

const box = 'rounded-xl border border-slate-200 bg-white p-4 dark:border-[#2A3042] dark:bg-[#181B26]';
const h2 = 'mb-3 text-base font-bold text-slate-900 dark:text-white';

/** "before" is either the same number some time ago (show the change) or a second number (show it as it is) */
function Change({ c }: { c: Insight['count'] }) {
  if (c.before === null) return null;
  const compare = /ago|yesterday|before/.test(c.beforeLabel);
  if (!compare) return <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{c.before} {c.beforeLabel}</p>;
  const d = c.now - c.before;
  const good = d === 0 ? null : (d > 0) === (c.better === 'up');
  const Icon = d > 0 ? ArrowUpRight : d < 0 ? ArrowDownRight : Minus;
  return (
    <p className={`mt-1 inline-flex items-center gap-1 text-sm font-semibold ${good === null ? 'text-slate-600 dark:text-slate-400' : good ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'}`}>
      <Icon size={16} aria-hidden="true" /> {d === 0 ? 'Same as' : `${d > 0 ? '+' : ''}${d} compared with`} {c.beforeLabel} ({c.before})
    </p>
  );
}

export default function PlatformInsightPage() {
  const { metric = '' } = useParams();
  const navigate = useNavigate();
  const panel = useCompanyPanel();
  const { isDark } = useTheme();
  const [data, setData] = useState<Insight | null>(null);
  const [error, setError] = useState('');
  const [find, setFind] = useState('');
  const [shown, setShown] = useState(50);

  useEffect(() => {
    let live = true;
    setData(null); setError(''); setFind(''); setShown(50);
    const d = new Date(); d.setHours(0, 0, 0, 0);
    api.get(`/platform/overview/insights/${metric}`, { params: { dayStart: d.toISOString() } })
      .then((r) => live && setData(r.data))
      .catch((e) => live && setError(serverMessage(e, 'This number could not be loaded.')));
    return () => { live = false; };
  }, [metric]);

  if (!data) return <div className="space-y-3"><PageHeader back={{ to: '/platform/home', label: 'Home' }} title="Loading" />{error ? <p role="alert" className="text-sm font-semibold text-red-700 dark:text-red-400">{error}</p> : <p className="text-sm text-slate-600 dark:text-slate-400">Loading</p>}</div>;

  const tick = { fill: isDark ? '#94A3B8' : '#475569', fontSize: 11 };
  const rows = data.table.rows.filter((r) => !find.trim() || Object.values(r.cells).join(' ').toLowerCase().includes(find.trim().toLowerCase()));
  const open = (r: { companyId?: string; link?: string }) => (r.link ? navigate(r.link) : r.companyId ? panel.open(r.companyId) : undefined);
  const total = data.trend.points.reduce((a, p) => a + p.value, 0);

  return (
    <div className="space-y-5">
      <PageHeader back={{ to: '/platform/home', label: 'Home' }} title={data.title}>
        {data.actions.map((a) => <Link key={a.to + a.label} to={a.to} className={plainBtn}>{a.label} <ArrowRight size={14} aria-hidden="true" /></Link>)}
      </PageHeader>

      <div className="grid gap-4 lg:grid-cols-3">
        <section className={`${box} lg:col-span-1`} aria-label="Now">
          <p className="text-sm font-semibold text-slate-600 dark:text-slate-400">Now</p>
          <p className="mt-1 text-4xl font-black text-slate-900 dark:text-white">{data.count.now}</p>
          <Change c={data.count} />
        </section>
        <section className={`${box} lg:col-span-2`} aria-label="What this number means">
          <h2 className="mb-2 flex items-center gap-2 text-base font-bold text-slate-900 dark:text-white"><Info size={17} className="text-crm-blue" aria-hidden="true" /> What this number means</h2>
          {data.explain.map((t, i) => <p key={i} className="mt-1 text-sm text-slate-700 dark:text-slate-300">{t}</p>)}
        </section>
      </div>

      <section className={box} aria-label={data.trend.title}>
        <h2 className={h2}>{data.trend.title}</h2>
        {total === 0 && data.key !== 'companies' ? <p className="text-sm text-slate-600 dark:text-slate-400">Nothing in this time.</p> : (
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.trend.points} margin={{ top: 5, right: 5, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={isDark ? '#1E293B' : '#E2E8F0'} vertical={false} />
                <XAxis dataKey="label" tick={tick} axisLine={false} tickLine={false} interval="preserveStartEnd" minTickGap={16} />
                <YAxis tick={tick} axisLine={false} tickLine={false} allowDecimals={false} />
                <Tooltip contentStyle={{ background: isDark ? '#181B26' : '#fff', border: `1px solid ${isDark ? '#2A3042' : '#E2E8F0'}`, borderRadius: 8, fontSize: 12 }} />
                <Bar dataKey="value" name={data.title} fill="#2E5EFF" radius={[4, 4, 0, 0]} maxBarSize={40} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </section>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {data.breakdowns.map((b) => {
          const top = Math.max(1, ...b.rows.map((r) => r.value));
          return (
            <section key={b.title} className={box} aria-label={b.title}>
              <h2 className={h2}>{b.title}</h2>
              {b.rows.length === 0 ? <p className="text-sm text-slate-600 dark:text-slate-400">Nothing yet.</p> : (
                <ul className="space-y-2">
                  {b.rows.map((r, i) => (
                    <li key={`${r.label}-${i}`} className="text-sm">
                      <div className="flex justify-between gap-2">
                        {r.companyId ? <button type="button" onClick={() => panel.open(r.companyId!)} className="min-w-0 truncate text-left font-semibold text-slate-900 hover:text-crm-blue hover:underline dark:text-white">{r.label}</button> : <span className="min-w-0 truncate font-semibold text-slate-900 dark:text-white">{r.label}</span>}
                        <span className="shrink-0 text-slate-600 dark:text-slate-400">{r.value}</span>
                      </div>
                      <div className="mt-1 h-1.5 rounded-full bg-slate-100 dark:bg-white/10"><div className="h-1.5 rounded-full bg-crm-blue" style={{ width: `${(r.value / top) * 100}%` }} /></div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          );
        })}
      </div>

      <section className={box} aria-label={data.table.title}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold text-slate-900 dark:text-white">{data.table.title} ({rows.length})</h2>
          <input type="search" value={find} onChange={(e) => { setFind(e.target.value); setShown(50); }} placeholder="Find in this list" aria-label="Find in this list" className={`${control} w-56`} />
        </div>
        {rows.length === 0 ? <p className="text-sm text-slate-600 dark:text-slate-400">{find ? 'Nothing matches.' : 'Nothing here right now.'}</p> : (
          <div className="overflow-hidden rounded-lg border border-slate-200 dark:border-[#2A3042]">
            <table className="stack-table w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs text-slate-700 dark:bg-[#141722] dark:text-slate-300">
                <tr>{data.table.columns.map((c) => <th key={c.key} className={`px-3 py-2 ${c.right ? 'text-right' : ''}`}>{c.label}</th>)}</tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-900 dark:divide-[#2A3042]/60 dark:text-slate-100">
                {rows.slice(0, shown).map((r, i) => (
                  <tr key={i} className={r.companyId || r.link ? 'cursor-pointer hover:bg-slate-50 dark:hover:bg-white/5' : ''} onClick={() => open(r)}>
                    {data.table.columns.map((c, j) => (
                      <td key={c.key} data-label={c.label} className={`px-3 py-2 ${c.right ? 'text-right' : ''}`}>
                        {j === 0 && (r.companyId || r.link) ? <button type="button" onClick={(e) => { e.stopPropagation(); open(r); }} className="text-left font-semibold hover:text-crm-blue hover:underline">{r.cells[c.key]}</button> : r.cells[c.key]}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {rows.length > shown && <button type="button" onClick={() => setShown(shown + 50)} className={`${plainBtn} mt-3`}>Show 50 more ({rows.length - shown} left)</button>}
      </section>
    </div>
  );
}
