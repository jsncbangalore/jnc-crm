/**
 * Reports for the platform team, in three tabs:
 *  - Usage: sign-ins, active people, leads, quotations and invoices per week, for all companies and for each one
 *  - Growth: new companies, trials that became paying, lost companies and companies in use, by month
 *  - Feedback and errors: how much, from which companies and pages, and how fast the team answers
 */
import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { PageHeader } from '../components/platform/PageHeader';
import { useCompanyPanel } from '../components/platform/CompanyPanel';
import { ago } from '../components/platform/platformParts';
import { control, plainBtn } from '../components/inventory/inventoryUi';
import { serverMessage } from '../utils/billTotals';
import { useTheme } from '../contexts/ThemeContext';
import { useAllowedPages } from '../hooks/useAllowedPages';
import api from '../services/api';

const box = 'rounded-xl border border-slate-200 bg-white p-4 dark:border-[#2A3042] dark:bg-[#181B26]';
const h2 = 'mb-3 text-base font-bold text-slate-900 dark:text-white';
const COLORS = { blue: '#2E5EFF', green: '#16A34A', red: '#DC2626', amber: '#D97706', slate: '#64748B' };
const shortDay = (k: string) => new Date(k).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
const shortMonth = (k: string) => new Date(k).toLocaleDateString('en-IN', { month: 'short', year: '2-digit' });

function Tile({ label, n, note }: { label: string; n: React.ReactNode; note?: string }) {
  return (
    <div className="rounded-xl bg-slate-100 p-3 dark:bg-white/5">
      <p className="text-xs font-semibold text-slate-600 dark:text-slate-400">{label}</p>
      <p className="mt-1 text-2xl font-black text-slate-900 dark:text-white">{n}</p>
      {note && <p className="text-xs text-slate-500 dark:text-slate-400">{note}</p>}
    </div>
  );
}

/** One small bar per week: how the sign-ins of a company go up or down */
function Spark({ values }: { values: number[] }) {
  const top = Math.max(1, ...values);
  return (
    <span className="inline-flex h-6 items-end gap-0.5" aria-label={`Sign-ins per week: ${values.join(', ')}`}>
      {values.map((v, i) => <span key={i} className="w-1.5 rounded-sm bg-crm-blue/70" style={{ height: `${Math.max(2, (v / top) * 24)}px` }} />)}
    </span>
  );
}

function useChartLook() {
  const { isDark } = useTheme();
  return {
    grid: isDark ? '#1E293B' : '#E2E8F0',
    tick: { fill: isDark ? '#94A3B8' : '#475569', fontSize: 11 },
    tip: { background: isDark ? '#181B26' : '#fff', border: `1px solid ${isDark ? '#2A3042' : '#E2E8F0'}`, borderRadius: 8, fontSize: 12 },
  };
}

function useReport<T>(url: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    setData(null);
    api.get(url).then((r) => live && setData(r.data)).catch((e) => live && setError(serverMessage(e, 'This report could not be loaded.')));
    return () => { live = false; };
  }, [url]);
  return { data, error };
}

const TABS = [['usage', 'Usage'], ['growth', 'Growth'], ['support', 'Feedback and errors']] as const;

export default function PlatformReportsPage() {
  const [params, setParams] = useSearchParams();
  const { can } = useAllowedPages();
  const tabs = TABS.filter(([k]) => k !== 'support' || can('feedback') || can('errors'));
  const tab = tabs.some(([k]) => k === params.get('tab')) ? params.get('tab')! : 'usage';
  return (
    <div className="space-y-5">
      <PageHeader title="Reports" text="How the companies use the CRM, how the platform grows, and what people tell you." />
      <nav aria-label="Report" className="flex w-fit flex-wrap gap-1 rounded-xl border border-slate-200 bg-white p-1 dark:border-[#2A3042] dark:bg-[#181B26]">
        {tabs.map(([k, label]) => (
          <button key={k} type="button" aria-pressed={tab === k} onClick={() => setParams(k === 'usage' ? {} : { tab: k }, { replace: true })}
            className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${tab === k ? 'bg-crm-blue text-white' : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/5'}`}>{label}</button>
        ))}
      </nav>
      {tab === 'usage' ? <Usage /> : tab === 'growth' ? <Growth /> : <Support />}
    </div>
  );
}

interface UsageRow { id: string; name: string; code: string; people: number; signIns: number; activePeople: number; leads: number; quotations: number; invoices: number; weekly: number[]; lastSignInAt: string | null }
interface UsageData { weeks: { start: string; signIns: number; activePeople: number; leads: number; quotations: number; invoices: number }[]; companies: UsageRow[]; unused: number }

function Usage() {
  const look = useChartLook();
  const panel = useCompanyPanel();
  const [weeks, setWeeks] = useState(8);
  const [find, setFind] = useState('');
  const [onlyUnused, setOnlyUnused] = useState(false);
  const [shown, setShown] = useState(25);
  const { data, error } = useReport<UsageData>(`/platform/reports/usage?weeks=${weeks}`);
  const total = useMemo(() => data?.weeks.reduce((a, w) => ({ signIns: a.signIns + w.signIns, leads: a.leads + w.leads, quotations: a.quotations + w.quotations, invoices: a.invoices + w.invoices }), { signIns: 0, leads: 0, quotations: 0, invoices: 0 }), [data]);
  const rows = (data?.companies || []).filter((c) => (!onlyUnused || c.signIns === 0) && (!find.trim() || `${c.name} ${c.code}`.toLowerCase().includes(find.trim().toLowerCase())));
  useEffect(() => setShown(25), [find, onlyUnused, weeks]);
  if (error) return <p role="alert" className="text-sm font-semibold text-red-700 dark:text-red-400">{error}</p>;
  return (
    <div className="space-y-4">
      <label className="flex w-fit items-center gap-2 text-sm text-slate-700 dark:text-slate-300">Time
        <select value={weeks} onChange={(e) => setWeeks(Number(e.target.value))} className={control}><option value={4}>Last 4 weeks</option><option value={8}>Last 8 weeks</option><option value={12}>Last 12 weeks</option></select>
      </label>
      {!data || !total ? <p className="text-sm text-slate-600 dark:text-slate-400">Loading</p> : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
            <Tile label="Sign-ins" n={total.signIns} />
            <Tile label="Companies used it" n={data.companies.length - data.unused} note={`of ${data.companies.length}`} />
            <Tile label="Leads" n={total.leads} />
            <Tile label="Quotations" n={total.quotations} />
            <Tile label="Invoices" n={total.invoices} />
          </div>
          <section className={box} aria-label="Each week">
            <h2 className={h2}>Each week</h2>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.weeks.map((w) => ({ ...w, label: shortDay(w.start) }))} margin={{ top: 5, right: 5, left: -20, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={look.grid} vertical={false} />
                  <XAxis dataKey="label" tick={look.tick} axisLine={false} tickLine={false} />
                  <YAxis tick={look.tick} axisLine={false} tickLine={false} allowDecimals={false} />
                  <Tooltip contentStyle={look.tip} />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="signIns" name="Sign-ins" fill={COLORS.blue} radius={[4, 4, 0, 0]} maxBarSize={44} />
                  <Bar dataKey="leads" name="Leads" fill={COLORS.green} radius={[4, 4, 0, 0]} maxBarSize={44} />
                  <Bar dataKey="invoices" name="Invoices" fill={COLORS.amber} radius={[4, 4, 0, 0]} maxBarSize={44} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </section>
          <section className={box} aria-label="Each company">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">Each company</h2>
              <div className="flex flex-wrap items-center gap-3">
                <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300"><input type="checkbox" checked={onlyUnused} onChange={(e) => setOnlyUnused(e.target.checked)} className="h-4 w-4 rounded" /> Only companies that did not use it ({data.unused})</label>
                <input type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find a company" aria-label="Find a company" className={`${control} w-48`} />
              </div>
            </div>
            <div className="overflow-hidden rounded-lg border border-slate-200 dark:border-[#2A3042]">
              <table className="stack-table w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs text-slate-700 dark:bg-[#141722] dark:text-slate-300">
                  <tr><th className="px-3 py-2">Company</th><th className="px-3 py-2">Weeks</th><th className="px-3 py-2 text-right">Sign-ins</th><th className="px-3 py-2 text-right">Active people</th><th className="px-3 py-2 text-right">Leads</th><th className="px-3 py-2 text-right">Quotations</th><th className="px-3 py-2 text-right">Invoices</th><th className="px-3 py-2">Last sign-in</th></tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-900 dark:divide-[#2A3042]/60 dark:text-slate-100">
                  {rows.length === 0 ? <tr><td colSpan={8} className="px-3 py-6 text-center text-slate-600 dark:text-slate-400">No company matches.</td></tr> : rows.slice(0, shown).map((c) => (
                    <tr key={c.id}>
                      <td data-label="Company" className="px-3 py-2"><button type="button" onClick={() => panel.open(c.id)} className="text-left font-semibold hover:text-crm-blue hover:underline">{c.name}</button><span className="block text-xs text-slate-500 dark:text-slate-400">{c.code}</span></td>
                      <td data-label="Weeks" className="px-3 py-2"><Spark values={c.weekly} /></td>
                      <td data-label="Sign-ins" className="px-3 py-2 text-right">{c.signIns}</td>
                      <td data-label="Active people" className="px-3 py-2 text-right">{c.activePeople} / {c.people}</td>
                      <td data-label="Leads" className="px-3 py-2 text-right">{c.leads}</td>
                      <td data-label="Quotations" className="px-3 py-2 text-right">{c.quotations}</td>
                      <td data-label="Invoices" className="px-3 py-2 text-right">{c.invoices}</td>
                      <td data-label="Last sign-in" className="px-3 py-2">{ago(c.lastSignInAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {rows.length > shown && <button type="button" onClick={() => setShown(shown + 25)} className={`${plainBtn} mt-3`}>Show 25 more ({rows.length - shown} left)</button>}
          </section>
        </>
      )}
    </div>
  );
}

interface GrowthMonth { month: string; newCompanies: number; fromWebsite: number; becamePaying: number; lost: number; trialsEndedUnpaid: number; inUseAtEnd: number }

function Growth() {
  const look = useChartLook();
  const { data, error } = useReport<{ months: GrowthMonth[] }>('/platform/reports/growth');
  if (error) return <p role="alert" className="text-sm font-semibold text-red-700 dark:text-red-400">{error}</p>;
  if (!data) return <p className="text-sm text-slate-600 dark:text-slate-400">Loading</p>;
  const m = data.months;
  const sum = (k: keyof GrowthMonth) => m.reduce((a, x) => a + Number(x[k]), 0);
  const last = m[m.length - 1];
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Tile label="Companies in use now" n={last.inUseAtEnd} />
        <Tile label="New in 12 months" n={sum('newCompanies')} note={`${sum('fromWebsite')} from the website`} />
        <Tile label="Became paying" n={sum('becamePaying')} note="trial ended by you as a full account" />
        <Tile label="Lost" n={sum('lost')} note={`and ${sum('trialsEndedUnpaid')} trials ended unpaid`} />
      </div>
      <section className={box} aria-label="Each month">
        <h2 className={h2}>Each month</h2>
        <div className="h-72">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={m.map((x) => ({ ...x, label: shortMonth(x.month) }))} margin={{ top: 5, right: 5, left: -20, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke={look.grid} vertical={false} />
              <XAxis dataKey="label" tick={look.tick} axisLine={false} tickLine={false} />
              <YAxis yAxisId="n" tick={look.tick} axisLine={false} tickLine={false} allowDecimals={false} />
              <YAxis yAxisId="use" orientation="right" tick={look.tick} axisLine={false} tickLine={false} allowDecimals={false} />
              <Tooltip contentStyle={look.tip} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Bar yAxisId="n" dataKey="newCompanies" name="New" fill={COLORS.blue} radius={[4, 4, 0, 0]} maxBarSize={44} />
              <Bar yAxisId="n" dataKey="becamePaying" name="Became paying" fill={COLORS.green} radius={[4, 4, 0, 0]} maxBarSize={44} />
              <Bar yAxisId="n" dataKey="lost" name="Lost" fill={COLORS.red} radius={[4, 4, 0, 0]} maxBarSize={44} />
              <Line yAxisId="use" dataKey="inUseAtEnd" name="In use (right)" stroke={COLORS.slate} strokeWidth={2} dot={false} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </section>
      <section className={box} aria-label="The months as numbers">
        <h2 className={h2}>The months as numbers</h2>
        <div className="overflow-hidden rounded-lg border border-slate-200 dark:border-[#2A3042]">
          <table className="stack-table w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs text-slate-700 dark:bg-[#141722] dark:text-slate-300"><tr><th className="px-3 py-2">Month</th><th className="px-3 py-2 text-right">New</th><th className="px-3 py-2 text-right">From the website</th><th className="px-3 py-2 text-right">Became paying</th><th className="px-3 py-2 text-right">Trials ended unpaid</th><th className="px-3 py-2 text-right">Lost</th><th className="px-3 py-2 text-right">In use at the end</th></tr></thead>
            <tbody className="divide-y divide-slate-100 text-slate-900 dark:divide-[#2A3042]/60 dark:text-slate-100">
              {[...m].reverse().map((x) => (
                <tr key={x.month}><td data-label="Month" className="px-3 py-2 font-semibold">{new Date(x.month).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}</td><td data-label="New" className="px-3 py-2 text-right">{x.newCompanies}</td><td data-label="From the website" className="px-3 py-2 text-right">{x.fromWebsite}</td><td data-label="Became paying" className="px-3 py-2 text-right">{x.becamePaying}</td><td data-label="Trials ended unpaid" className="px-3 py-2 text-right">{x.trialsEndedUnpaid}</td><td data-label="Lost" className="px-3 py-2 text-right">{x.lost}</td><td data-label="In use at the end" className="px-3 py-2 text-right">{x.inUseAtEnd}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

interface SupportData {
  feedback?: { months: { month: string; problem: number; idea: number; question: number }[]; open: Record<string, number>; byCompany: { id: string; name: string; count: number }[]; answerHours: number | null; answered: number; total: number };
  errors?: { days: { day: string; count: number }[]; pages: { page: string; count: number }[]; companies: { id: string; name: string; count: number }[] };
}

function TopList({ title, rows, open }: { title: string; rows: { key: string; label: string; count: number }[]; open?: (key: string) => void }) {
  const top = Math.max(1, ...rows.map((r) => r.count));
  return (
    <section className={box} aria-label={title}>
      <h2 className={h2}>{title}</h2>
      {rows.length === 0 ? <p className="text-sm text-slate-600 dark:text-slate-400">Nothing yet.</p> : (
        <ul className="space-y-2">
          {rows.map((r) => (
            <li key={r.key} className="text-sm">
              <div className="flex justify-between gap-2">{open ? <button type="button" onClick={() => open(r.key)} className="min-w-0 truncate text-left font-semibold text-slate-900 hover:text-crm-blue hover:underline dark:text-white">{r.label}</button> : <span className="min-w-0 truncate font-semibold text-slate-900 dark:text-white">{r.label}</span>}<span className="shrink-0 text-slate-600 dark:text-slate-400">{r.count}</span></div>
              <div className="mt-1 h-1.5 rounded-full bg-slate-100 dark:bg-white/10"><div className="h-1.5 rounded-full bg-crm-blue" style={{ width: `${(r.count / top) * 100}%` }} /></div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Support() {
  const look = useChartLook();
  const panel = useCompanyPanel();
  const { data, error } = useReport<SupportData>('/platform/reports/support');
  if (error) return <p role="alert" className="text-sm font-semibold text-red-700 dark:text-red-400">{error}</p>;
  if (!data) return <p className="text-sm text-slate-600 dark:text-slate-400">Loading</p>;
  const f = data.feedback, e = data.errors;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {f && <Tile label="Feedback waiting" n={(f.open.new || 0) + (f.open.working || 0)} note={`${f.open.new || 0} new, ${f.open.working || 0} working on it`} />}
        {f && <Tile label="First answer after" n={f.answerHours == null ? '-' : f.answerHours < 1 ? `${Math.round(f.answerHours * 60)} min` : `${f.answerHours} h`} note={`${f.answered} of ${f.total} answered (90 days)`} />}
        {e && <Tile label="Errors in 30 days" n={e.days.reduce((a, d) => a + d.count, 0)} />}
        {e && <Tile label="Errors today" n={e.days[e.days.length - 1]?.count || 0} />}
      </div>
      {f && (
        <section className={box} aria-label="Feedback each month">
          <h2 className={h2}>Feedback each month</h2>
          {f.months.every((x) => !x.problem && !x.idea && !x.question) ? <p className="text-sm text-slate-600 dark:text-slate-400">No feedback in the last 12 months.</p> : (
            <div className="h-60">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={f.months.map((x) => ({ ...x, label: shortMonth(x.month) }))} margin={{ top: 5, right: 5, left: -20, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={look.grid} vertical={false} />
                  <XAxis dataKey="label" tick={look.tick} axisLine={false} tickLine={false} />
                  <YAxis tick={look.tick} axisLine={false} tickLine={false} allowDecimals={false} />
                  <Tooltip contentStyle={look.tip} />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="problem" name="Problems" stackId="k" fill={COLORS.red} maxBarSize={44} />
                  <Bar dataKey="idea" name="Ideas" stackId="k" fill={COLORS.amber} maxBarSize={44} />
                  <Bar dataKey="question" name="Questions" stackId="k" fill={COLORS.blue} radius={[4, 4, 0, 0]} maxBarSize={44} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>
      )}
      {e && (
        <section className={box} aria-label="Errors each day">
          <h2 className={h2}>Errors each day (30 days)</h2>
          <div className="h-52">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={e.days.map((d) => ({ ...d, label: shortDay(d.day) }))} margin={{ top: 5, right: 5, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={look.grid} vertical={false} />
                <XAxis dataKey="label" tick={look.tick} axisLine={false} tickLine={false} interval={4} />
                <YAxis tick={look.tick} axisLine={false} tickLine={false} allowDecimals={false} />
                <Tooltip contentStyle={look.tip} />
                <Bar dataKey="count" name="Errors" fill={COLORS.red} radius={[3, 3, 0, 0]} maxBarSize={24} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      )}
      <div className="grid gap-4 lg:grid-cols-3">
        {f && <TopList title="Most feedback (90 days)" rows={f.byCompany.map((c) => ({ key: c.id, label: c.name, count: c.count }))} open={panel.open} />}
        {e && <TopList title="Most errors (30 days)" rows={e.companies.map((c) => ({ key: c.id, label: c.name, count: c.count }))} open={panel.open} />}
        {e && <TopList title="Pages with errors (30 days)" rows={e.pages.map((p) => ({ key: p.page, label: p.page, count: p.count }))} />}
      </div>
    </div>
  );
}
