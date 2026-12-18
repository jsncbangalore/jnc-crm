/**
 * Settings > Help > Give the CRM team access.
 * An administrator writes what the problem is and for how long; the CRM team can then enter the company (and only then).
 * While they are inside they cannot touch passwords, two-step sign-in, email or phone. Every visit is listed here.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, Eye, KeyRound, MessageSquare, Plus, ShieldCheck, Wrench } from 'lucide-react';
import HelpHeader from '../components/feedback/HelpHeader';
import { askConfirm } from '../components/common/ConfirmDialog';
import { control, mainBtn } from '../components/inventory/inventoryUi';
import { serverMessage } from '../utils/billTotals';
import api from '../services/api';

interface Visit { label: string; count: number }
interface Item { id: string; what: 'visit' | 'given' | 'extended' | 'stopped' | 'ended'; who: string | null; at: string; pages?: Visit[]; changes?: { label: string; at: string }[] }
interface Status {
  open: boolean; until: string | null; given: string | null; byName: string | null; problem: string | null; mode: 'look' | 'fix' | null; mayChange: boolean;
  chat: { id: string; text: string } | null; chats: { id: string; text: string }[]; history: Item[];
}
const TIMES = [[1, '1 hour'], [24, '1 day'], [72, '3 days'], [168, '7 days']] as const;
const MODES = [
  { key: 'look', icon: Eye, title: 'Look only', text: 'Look only: they can see, not change.' },
  { key: 'fix', icon: Wrench, title: 'Can fix', text: 'Can fix: they may change things to fix it.' },
] as const;
const SHORT: Record<number, string> = { 1: '1 h', 24: '1 day', 72: '3 days', 168: '7 days' };
const seg = 'inline-flex rounded-xl border border-slate-300 bg-slate-50 p-0.5 dark:border-[#2A3042] dark:bg-[#12151F]';
const segBtn = (on: boolean) => `inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold ${on ? 'bg-crm-blue !text-white shadow-sm' : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'}`;
const when = (d: string) => new Date(d).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const time = (d: string) => new Date(d).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
const box = 'rounded-2xl border border-slate-200 bg-white p-5 dark:border-[#2A3042] dark:bg-[#181B26]';

export default function SupportAccessPage() {
  const [s, setS] = useState<Status | null>(null);
  const [error, setError] = useState('');
  const [hours, setHours] = useState(24);
  const [mode, setMode] = useState<'look' | 'fix'>('look');
  const [chatId, setChatId] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const [openVisit, setOpenVisit] = useState('');
  const load = useCallback(() => { api.get('/support-access').then((r) => { setS(r.data); setError(''); }).catch((e) => setError(serverMessage(e, 'This could not be loaded.'))); }, []);
  useEffect(load, [load]);

  const chooseChat = (id: string) => {
    setChatId(id);
    const c = s?.chats.find((x) => x.id === id);
    if (c && !problem.trim()) setProblem(c.text); // the chat's problem, to start from
  };
  const give = async (e: React.FormEvent) => {
    e.preventDefault();
    if (problem.trim().length < 5) return setError('Write what the problem is, so the CRM team knows what to look at.');
    setBusy(true); setError('');
    try { setS((await api.post('/support-access', { hours, problem: problem.trim(), mode, ...(chatId ? { chatId } : {}) })).data); setProblem(''); setChatId(''); } catch (err) { setError(serverMessage(err, 'Access could not be given.')); } finally { setBusy(false); }
  };
  const extend = async () => {
    setBusy(true); setError('');
    try { setS((await api.post('/support-access/extend', { hours: 24 })).data); } catch (err) { setError(serverMessage(err, 'The access could not be made longer.')); } finally { setBusy(false); }
  };
  const stop = async () => {
    if (!(await askConfirm({ title: 'Stop the access', text: 'The CRM team leaves your company at once, also in the middle of a visit.', yes: 'Stop access now', danger: true }))) return;
    setBusy(true);
    try { setS((await api.delete('/support-access')).data); } catch (err) { setError(serverMessage(err, 'The access could not be stopped.')); } finally { setBusy(false); }
  };

  return (
    <div className="space-y-6">
      <HelpHeader title="Give the CRM team access" text="Let the CRM team look inside your company to find a problem. Only for the time you choose, and you can stop it at any time." />
      {error && <p role="alert" className="text-sm font-semibold text-red-700 dark:text-red-400">{error}</p>}
      {!s ? <p className="text-sm text-slate-600 dark:text-slate-400">Loading</p> : (
        <>
          {/* only while access is open: when it is not, the page just offers to give it */}
          {s.open && <section aria-label="Access now" className={`${box} border-emerald-300 dark:border-emerald-500/40`}>
            <div className="flex items-start gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"><ShieldCheck size={20} aria-hidden="true" /></span>
              <div className="min-w-0 flex-1 text-sm">
                <p className="flex flex-wrap items-center gap-2 text-base font-bold text-slate-900 dark:text-white">
                  The CRM team can enter until {when(s.until!)}
                  <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-bold ${s.mode === 'look' ? 'bg-sky-100 text-sky-800 dark:bg-sky-500/15 dark:text-sky-300' : 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300'}`}>
                    {s.mode === 'look' ? <><Eye size={12} aria-hidden="true" /> Look only</> : <><Wrench size={12} aria-hidden="true" /> Can fix things</>}
                  </span>
                </p>
                <p className="mt-1 text-slate-700 dark:text-slate-300">Given by {s.byName} on {when(s.given!)}.</p>
                <p className="mt-2 rounded-lg bg-slate-50 px-3 py-2 text-slate-800 dark:bg-white/5 dark:text-slate-200"><span className="font-semibold">The problem:</span> {s.problem}</p>
                {s.chat && <Link to={`/support/chat?id=${s.chat.id}`} className="mt-2 inline-flex items-center gap-1 font-semibold text-crm-blue hover:underline"><MessageSquare size={14} aria-hidden="true" /> For the chat: {s.chat.text}</Link>}
                <p className="mt-2 text-slate-600 dark:text-slate-400">{s.mode === 'look' ? 'They can only look. ' : ''}They can never change passwords, two-step sign-in, email or phone, or sign anyone out.</p>
              </div>
            </div>
            {s.mayChange && (
              <div className="mt-4 flex flex-wrap justify-end gap-2">
                <button type="button" disabled={busy} onClick={() => void extend()} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-4 py-2 text-sm font-bold text-slate-800 hover:bg-slate-50 disabled:opacity-50 dark:border-[#2A3042] dark:text-slate-200 dark:hover:bg-white/5"><Plus size={15} aria-hidden="true" /> Add 1 more day</button>
                <button type="button" disabled={busy} onClick={() => void stop()} className="rounded-lg bg-red-600 px-4 py-2 text-sm font-bold text-white hover:bg-red-700 disabled:opacity-50">Stop access now</button>
              </div>
            )}
          </section>}

          {!s.open && (s.mayChange ? (
            <form onSubmit={give} className={`${box} space-y-3`} noValidate aria-label="Give access">
              <div className="flex flex-wrap items-end justify-between gap-2">
                <label htmlFor="access-problem" className="text-sm font-bold text-slate-900 dark:text-white">What is the problem?</label>
                {s.chats.length > 0 && (
                  <select aria-label="Which chat is it for?" value={chatId} onChange={(e) => chooseChat(e.target.value)} className="h-8 max-w-[260px] rounded-lg border border-slate-300 bg-white px-2 text-xs text-slate-700 dark:border-[#2A3042] dark:bg-[#12151F] dark:text-slate-300">
                    <option value="">From a chat (not needed)</option>
                    {s.chats.map((c) => <option key={c.id} value={c.id}>{c.text}</option>)}
                  </select>
                )}
              </div>
              <textarea id="access-problem" rows={2} maxLength={1000} value={problem} onChange={(e) => setProblem(e.target.value)} placeholder="For example: the invoice PDF shows the wrong date" className={`${control} w-full`} />
              <div className="flex flex-wrap items-center gap-2">
                <div className={seg} role="radiogroup" aria-label="What may they do?">
                  {MODES.map((m) => (
                    <button key={m.key} type="button" role="radio" aria-checked={mode === m.key} title={m.text} onClick={() => setMode(m.key)} className={segBtn(mode === m.key)}>
                      <m.icon size={14} aria-hidden="true" /> {m.title}
                    </button>
                  ))}
                </div>
                <div className={seg} role="radiogroup" aria-label="For how long?">
                  {TIMES.map(([h, l]) => <button key={h} type="button" role="radio" aria-checked={hours === h} aria-label={l} onClick={() => setHours(h)} className={segBtn(hours === h)}>{SHORT[h]}</button>)}
                </div>
                <button type="submit" disabled={busy} className={`${mainBtn} ml-auto`}><KeyRound size={15} aria-hidden="true" /> {busy ? 'Giving access' : 'Give access'}</button>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">{MODES.find((m) => m.key === mode)!.text} You get an email when they enter.</p>
            </form>
          ) : <p className={`${box} text-sm text-slate-700 dark:text-slate-300`}>Only an administrator of your company can give the CRM team access. Ask your administrator.</p>)}

          <section aria-label="What happened" className={box}>
            <h2 className="mb-3 text-base font-bold text-slate-900 dark:text-white">What happened</h2>
            {s.history.length === 0 ? <p className="text-sm text-slate-600 dark:text-slate-400">Nothing yet.</p> : (
              <ul className="divide-y divide-slate-100 text-sm dark:divide-[#2A3042]">
                {s.history.map((h) => h.what === 'visit' ? (
                  <li key={h.id} className="py-2">
                    <button type="button" aria-expanded={openVisit === h.id} onClick={() => setOpenVisit(openVisit === h.id ? '' : h.id)} className="flex w-full flex-wrap items-center gap-2 text-left">
                      <span className="font-semibold text-slate-900 dark:text-slate-100">The CRM team entered your company</span>
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-700 dark:bg-white/10 dark:text-slate-300">{h.pages!.length} {h.pages!.length === 1 ? 'page' : 'pages'} · {h.changes!.length} {h.changes!.length === 1 ? 'change' : 'changes'}</span>
                      <span className="ml-auto text-slate-500 dark:text-slate-400">{when(h.at)}</span>
                      <ChevronDown size={16} className={`text-slate-400 transition-transform ${openVisit === h.id ? 'rotate-180' : ''}`} aria-hidden="true" />
                    </button>
                    {openVisit === h.id && (
                      <div className="mt-2 grid gap-3 rounded-xl bg-slate-50 p-3 dark:bg-white/5 md:grid-cols-2">
                        <div>
                          <p className="mb-1 text-xs font-bold uppercase tracking-wide text-slate-500">Pages they opened</p>
                          {h.pages!.length ? <div className="flex flex-wrap gap-1.5">{h.pages!.map((p) => <span key={p.label} className="rounded-full bg-white px-2.5 py-0.5 text-xs font-semibold text-slate-800 ring-1 ring-slate-200 dark:bg-[#181B26] dark:text-slate-200 dark:ring-[#2A3042]">{p.label}{p.count > 1 ? ` ×${p.count}` : ''}</span>)}</div> : <p className="text-slate-600 dark:text-slate-400">No pages recorded.</p>}
                        </div>
                        <div>
                          <p className="mb-1 text-xs font-bold uppercase tracking-wide text-slate-500">What they changed</p>
                          {h.changes!.length ? <ul className="space-y-0.5">{h.changes!.map((c, i) => <li key={i} className="text-slate-800 dark:text-slate-200"><span className="text-slate-500">{time(c.at)}</span> · {c.label}</li>)}</ul> : <p className="text-slate-600 dark:text-slate-400">Nothing. They only looked.</p>}
                        </div>
                      </div>
                    )}
                  </li>
                ) : (
                  <li key={h.id} className="flex flex-wrap justify-between gap-2 py-2">
                    <span className="text-slate-900 dark:text-slate-100">{h.what === 'given' ? `${h.who} gave the CRM team access` : h.what === 'extended' ? `${h.who} added 1 more day` : h.what === 'stopped' ? `${h.who} stopped the access` : 'The time was up: the access ended'}</span>
                    <span className="text-slate-500 dark:text-slate-400">{when(h.at)}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  );
}
