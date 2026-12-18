/**
 * Sign-ups: every new company with its free trial, whether anybody uses it, and the team's call notes.
 * Second tab: people who asked for a demo on the website, and whether they made an account later.
 */
import { useCompanyPanel } from '../components/platform/CompanyPanel';
import { PageHeader } from '../components/platform/PageHeader';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Building2, CalendarClock, Mail, NotebookPen, Phone, Timer } from 'lucide-react';
import { control, plainBtn } from '../components/inventory/inventoryUi';
import { DAY, Note, NotesWindow, TrialTag, TrialWindow, ago, day, trialLeft } from '../components/platform/platformParts';
import { serverMessage } from '../utils/billTotals';
import { signupsApi } from '../services/api';
import { useAllowedPages } from '../hooks/useAllowedPages';

interface Signup {
  id: string; name: string; code: string; city: string | null; state: string | null; status: string; signupSource: string | null; trialEndsAt: string | null; createdAt: string;
  admin: { name: string; email: string; phone: string | null } | null;
  counts: { users: number; leads: number; quotations: number; invoices: number };
  lastSignInAt: string | null; lastNote: Note | null; nextCallAt: string | null; notes: number;
}
interface Demo {
  id: string; leadNumber: string; status: string; customerName: string; customerEmail: string | null; customerPhone: string | null; city: string | null;
  productCategory: string | null; message: string; company: string; createdAt: string; joined: { id: string; name: string; code: string } | null;
}

const endOfToday = () => { const d = new Date(); d.setHours(23, 59, 59, 999); return d.getTime(); };
const toCall = (s: Signup) => Boolean(s.nextCallAt && new Date(s.nextCallAt).getTime() <= endOfToday());
const quiet = (s: Signup) => !s.lastSignInAt || Date.now() - new Date(s.lastSignInAt).getTime() > 3 * DAY;

const SHOW = [
  ['all', 'All', () => true],
  ['call', 'Call today', toCall],
  ['ending', 'Trial ends in 3 days', (s: Signup) => { const l = trialLeft(s); return l !== null && l > 0 && l <= 3; }],
  ['ended', 'Trial ended', (s: Signup) => { const l = trialLeft(s); return l !== null && l <= 0; }],
  ['quiet', 'Nobody signed in for 3 days', quiet],
] as const;


const card = 'rounded-xl border border-slate-200 bg-white p-4 dark:border-[#2A3042] dark:bg-[#181B26]';
const tag = 'inline-flex rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700 dark:bg-white/10 dark:text-slate-300';

export default function PlatformSignupsPage() {
  const { can } = useAllowedPages();
  const panel = useCompanyPanel();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'demo' ? 'demo' : 'new';
  const show = params.get('show') || 'all';
  const days = ['7', '30', '90', '365'].includes(params.get('days') || '') ? Number(params.get('days')) : 30;
  const [rows, setRows] = useState<Signup[] | null>(null);
  const [demo, setDemo] = useState<{ configured: boolean; company: { name: string } | null; items: Demo[] } | null>(null);
  const [error, setError] = useState('');
  const [notesFor, setNotesFor] = useState<Signup | null>(null);
  const [trialFor, setTrialFor] = useState<Signup | null>(null);

  const set = (changes: Record<string, string>) => {
    const next = new URLSearchParams(params);
    Object.entries(changes).forEach(([k, v]) => (v ? next.set(k, v) : next.delete(k)));
    setParams(next, { replace: true });
  };
  const load = useCallback(() => {
    setError('');
    if (tab === 'new') signupsApi.list(days).then((r) => setRows(r.data.items)).catch((e) => setError(serverMessage(e, 'The new companies could not be loaded.')));
    else signupsApi.demoRequests(days).then((r) => setDemo(r.data)).catch((e) => setError(serverMessage(e, 'The demo requests could not be loaded.')));
  }, [tab, days]);
  useEffect(load, [load]);

  const counts = useMemo(() => Object.fromEntries(SHOW.map(([k, , f]) => [k, (rows || []).filter(f as (s: Signup) => boolean).length])), [rows]);
  const shown = (rows || []).filter((SHOW.find(([k]) => k === show) || SHOW[0])[2] as (s: Signup) => boolean);

  return (
    <div className="space-y-5">
      <PageHeader title="Sign-ups" text="New companies, their free trial, your call notes, and people who asked for a demo." />
      <div className="flex flex-wrap items-center gap-2">
        <nav aria-label="Show" className="flex gap-1 rounded-xl border border-slate-200 bg-white p-1 dark:border-[#2A3042] dark:bg-[#181B26]">
          {([['new', 'New companies'], ['demo', 'Demo requests']] as const).map(([k, label]) => (
            <button key={k} type="button" aria-pressed={tab === k} onClick={() => set({ tab: k === 'demo' ? 'demo' : '', show: '' })} className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${tab === k ? 'bg-crm-blue text-white' : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/5'}`}>{label}</button>
          ))}
        </nav>
        <select aria-label="Time" value={String(days)} onChange={(e) => set({ days: e.target.value === '30' ? '' : e.target.value })} className={control}>
          <option value="7">Last 7 days</option><option value="30">Last 30 days</option><option value="90">Last 90 days</option><option value="365">Last year</option>
        </select>
      </div>
      {error && <p role="alert" className="text-sm font-semibold text-red-700 dark:text-red-400">{error}</p>}

      {tab === 'new' ? (
        <>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Filter">
            {SHOW.map(([k, label]) => (
              <button key={k} type="button" aria-pressed={show === k} onClick={() => set({ show: k === 'all' ? '' : k })}
                className={`rounded-full border px-3 py-1 text-sm font-semibold ${show === k ? 'border-crm-blue bg-crm-blue text-white' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-[#2A3042] dark:bg-[#181B26] dark:text-slate-300 dark:hover:bg-white/5'}`}>
                {label} ({counts[k] ?? 0})
              </button>
            ))}
          </div>
          {rows === null ? <p className="text-sm text-slate-600 dark:text-slate-400">Loading</p>
            : shown.length === 0 ? <p className={`${card} text-sm text-slate-600 dark:text-slate-400`}>{rows.length ? 'No company matches this filter.' : 'No new companies in this time.'}</p>
            : (
              <ul className="space-y-3">
                {shown.map((s) => (
                  <li key={s.id} className={card}>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-base font-bold text-slate-900 dark:text-white">{s.name} <span className="font-mono text-xs font-semibold text-slate-500 dark:text-slate-400">{s.code}</span></h2>
                      <span className={tag}>{s.signupSource === 'self_signup' ? 'Signed up on the website' : 'Made by the platform team'}</span>
                      <TrialTag s={s} />
                      {s.status !== 'active' && <span className="inline-flex rounded-full bg-rose-100 px-2 py-0.5 text-xs font-bold text-rose-800 dark:bg-rose-500/15 dark:text-rose-300">Suspended</span>}
                    </div>
                    {s.admin && (
                      <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-slate-800 dark:text-slate-200">
                        <span className="font-semibold">{s.admin.name}</span>
                        {s.admin.phone && <a href={`tel:${s.admin.phone.replace(/[^\d+]/g, '')}`} className="inline-flex items-center gap-1 text-crm-blue hover:underline"><Phone size={13} aria-hidden="true" /> {s.admin.phone}</a>}
                        <a href={`mailto:${s.admin.email}`} className="inline-flex min-w-0 items-center gap-1 break-all text-crm-blue hover:underline"><Mail size={13} aria-hidden="true" /> {s.admin.email}</a>
                      </p>
                    )}
                    <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                      Joined {day(s.createdAt)}{s.city || s.state ? `, ${[s.city, s.state].filter(Boolean).join(', ')}` : ''} · last sign-in {ago(s.lastSignInAt)} · {s.counts.users} {s.counts.users === 1 ? 'person' : 'people'}, {s.counts.leads} leads, {s.counts.quotations} quotations, {s.counts.invoices} invoices
                    </p>
                    {(s.lastNote || s.nextCallAt) && (
                      <div className="mt-2 rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-800 dark:bg-white/5 dark:text-slate-200">
                        {s.lastNote && <p className="break-words"><span className="font-semibold">Last note:</span> {s.lastNote.text} <span className="text-xs text-slate-500 dark:text-slate-400">({s.lastNote.authorName}, {day(s.lastNote.createdAt)})</span></p>}
                        {s.nextCallAt && <p className={`mt-0.5 inline-flex items-center gap-1 text-xs font-bold ${toCall(s) ? 'text-rose-700 dark:text-rose-400' : 'text-slate-700 dark:text-slate-300'}`}><CalendarClock size={13} aria-hidden="true" /> Next call: {day(s.nextCallAt)}{toCall(s) ? ' (today or late)' : ''}</p>}
                      </div>
                    )}
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button type="button" onClick={() => setNotesFor(s)} className={plainBtn}><NotebookPen size={15} aria-hidden="true" /> Notes{s.notes ? ` (${s.notes})` : ''}</button>
                      {can('trial') && <button type="button" onClick={() => setTrialFor(s)} className={plainBtn}><Timer size={15} aria-hidden="true" /> Trial</button>}
                      <button type="button" onClick={() => panel.open(s.id)} className={plainBtn}><Building2 size={15} aria-hidden="true" /> Open the company</button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
        </>
      ) : demo === null ? <p className="text-sm text-slate-600 dark:text-slate-400">Loading</p>
        : !demo.configured ? <p className={`${card} text-sm text-slate-700 dark:text-slate-300`}>The demo form of the website is not switched on: the server has no company to save the requests in (PLATFORM_LEADS_TENANT_ID).</p>
        : (
          <>
            <p className="text-sm text-slate-600 dark:text-slate-400">They are also leads in {demo.company?.name}. Work on them there.</p>
            {demo.items.length === 0 ? <p className={`${card} text-sm text-slate-600 dark:text-slate-400`}>No demo requests in this time.</p> : (
              <ul className="space-y-3">
                {demo.items.map((d) => (
                  <li key={d.id} className={card}>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-base font-bold text-slate-900 dark:text-white">{d.customerName}{d.company ? <span className="font-normal text-slate-600 dark:text-slate-400">, {d.company}</span> : null}</h2>
                      <span className={tag}>{d.leadNumber} · {d.status}</span>
                      {d.joined ? <button type="button" onClick={() => panel.open(d.joined!.id)} className="inline-flex rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-bold text-emerald-800 hover:underline dark:bg-emerald-500/15 dark:text-emerald-300">Made an account: {d.joined.name}</button>
                        : <span className="inline-flex rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-900 dark:bg-amber-500/15 dark:text-amber-300">No account yet</span>}
                    </div>
                    <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                      {d.customerPhone && <a href={`tel:${d.customerPhone.replace(/[^\d+]/g, '')}`} className="inline-flex items-center gap-1 text-crm-blue hover:underline"><Phone size={13} aria-hidden="true" /> {d.customerPhone}</a>}
                      {d.customerEmail && <a href={`mailto:${d.customerEmail}`} className="inline-flex items-center gap-1 break-all text-crm-blue hover:underline"><Mail size={13} aria-hidden="true" /> {d.customerEmail}</a>}
                    </p>
                    <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">Asked {day(d.createdAt)}{d.city ? `, ${d.city}` : ''}{d.productCategory ? ` · ${d.productCategory}` : ''}</p>
                    {d.message && d.message !== 'Walkthrough request' && <p className="mt-2 whitespace-pre-wrap break-words text-sm text-slate-800 dark:text-slate-200">{d.message}</p>}
                  </li>
                ))}
              </ul>
            )}
          </>
        )}

      {notesFor && <NotesWindow s={notesFor} onClose={() => setNotesFor(null)} onSaved={load} />}
      {trialFor && <TrialWindow s={trialFor} onClose={() => setTrialFor(null)} onSaved={load} />}
    </div>
  );
}
