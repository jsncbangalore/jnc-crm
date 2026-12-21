/**
 * Settings > Access requests.
 * Admins and sub-admins: the requests waiting for them (a person asks for a page; the CRM team asks to enter the
 * company, only admins), with Accept and Decline, and what was decided. Everybody: ask for a page, and their own requests.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, Eye, Headset, KeyRound, Send, Wrench, X } from 'lucide-react';
import { PageTitle } from '../components/settings/PageTitle';
import { control, mainBtn, plainBtn } from '../components/inventory/inventoryUi';
import { accessRequestsApi } from '../services/api';
import { serverMessage } from '../utils/billTotals';
import { COMPANY_PAGE_REGISTRY } from '../config/page-registry';
import { useAllowedPages } from '../hooks/useAllowedPages';
import { useAuth } from '../contexts/AuthContext';
import { ACCESS_REQUESTS_CHANGED } from '../hooks/useAccessRequestCount';
import { askConfirm } from '../components/common/ConfirmDialog';
import { ROLE_LABELS } from '../config/roles-permissions';

interface Req { id: string; kind: 'page' | 'crm_team'; userName: string; pageKey: string | null; pageLabel: string | null; reason: string | null; mode: string | null; hours: number | null; status: string; decidedBy: string | null; decidedAt: string | null; note: string | null; createdAt: string }
const box = 'rounded-2xl border border-slate-200 bg-white p-5 dark:border-[#2A3042] dark:bg-[#181B26]';
const when = (d: string) => new Date(d).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit' });
const LONG: Record<number, string> = { 1: '1 hour', 24: '1 day', 72: '3 days', 168: '7 days' };
const STATUS: Record<string, [string, string]> = {
  pending: ['Waiting', 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300'],
  accepted: ['Accepted', 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300'],
  declined: ['Declined', 'bg-rose-100 text-rose-800 dark:bg-rose-500/15 dark:text-rose-300'],
  cancelled: ['Cancelled', 'bg-slate-100 text-slate-700 dark:bg-white/10 dark:text-slate-300'],
};
const Tag = ({ s }: { s: string }) => <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${STATUS[s]?.[1] || ''}`}>{STATUS[s]?.[0] || s}</span>;
const seg = 'inline-flex rounded-lg border border-slate-300 bg-slate-50 p-0.5 dark:border-[#2A3042] dark:bg-[#12151F]';
const segBtn = (on: boolean) => `inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold ${on ? 'bg-crm-blue !text-white' : 'text-slate-600 dark:text-slate-400'}`;

export default function AccessRequestsPage() {
  const { isImpersonating } = useAuth();
  const { mayOpen } = useAllowedPages();
  const [data, setData] = useState<{ decides: boolean; pending: Req[]; done: Req[]; mine: Req[] } | null>(null);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [extra, setExtra] = useState<{ id: string; name: string; role: string; pages: string[] }[]>([]);
  const load = useCallback(() => {
    accessRequestsApi.extra().then((r) => setExtra(r.data?.people || [])).catch(() => setExtra([]));
    return accessRequestsApi.list().then((r) => { setData(r.data); setError(''); }).catch((e) => setError(serverMessage(e, 'The requests could not be loaded.')));
  }, []);
  const removeExtra = async (person: { id: string; name: string }, key: string) => {
    const name = COMPANY_PAGE_REGISTRY[key]?.label || key;
    if (!(await askConfirm({ title: `Take back ${name}?`, text: `${person.name} can no longer open ${name} (unless their role has it).`, yes: 'Take it back', danger: true }))) return;
    try { await accessRequestsApi.removeExtra(person.id, key); void load(); } catch (e) { setError(serverMessage(e, 'It could not be taken back.')); }
  };
  useEffect(() => { void load(); }, [load]);
  const changed = () => { void load(); window.dispatchEvent(new Event(ACCESS_REQUESTS_CHANGED)); };

  // pages this person cannot open yet (Help and the like are for everybody)
  const missing = useMemo(() => Object.values(COMPANY_PAGE_REGISTRY).filter((p) => !['notifications', 'daily_activities'].includes(p.key) && !mayOpen(p.key)), [mayOpen]);
  const [pageKey, setPageKey] = useState('');
  const [reason, setReason] = useState('');
  const ask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pageKey) return setError('Choose the page you need.');
    setError(''); setMsg('');
    try { await accessRequestsApi.ask({ pageKey, pageLabel: COMPANY_PAGE_REGISTRY[pageKey]?.label, ...(reason.trim() ? { reason: reason.trim() } : {}) }); setPageKey(''); setReason(''); setMsg('Asked. Your admin can accept or decline it; you see the answer here and in the bell.'); changed(); } catch (err) { setError(serverMessage(err, 'The request could not be sent.')); }
  };

  return (
    <div className="space-y-6">
      <PageTitle title="Access requests" text="Ask for a page you cannot open. Admins accept or decline requests here, also when the CRM team asks to enter your company." />
      {error && <p role="alert" className="text-sm font-semibold text-red-700 dark:text-red-400">{error}</p>}
      {msg && <p role="status" className="text-sm font-semibold text-emerald-700 dark:text-emerald-400">{msg}</p>}
      {!data ? <p className="text-sm text-slate-500">Loading</p> : (
        <>
          {data.decides && (
            <section aria-label="Waiting for you" className={box}>
              <h2 className="mb-3 text-base font-bold text-slate-900 dark:text-white">Waiting for you {data.pending.length > 0 && <span className="ml-1 rounded-full bg-rose-600 px-2 text-xs text-white">{data.pending.length}</span>}</h2>
              {data.pending.length === 0 ? <p className="text-sm text-slate-600 dark:text-slate-400">Nothing waiting.</p> : (
                <ul className="space-y-3">{data.pending.map((r) => <Decide key={r.id} r={r} onDone={changed} onError={setError} />)}</ul>
              )}
            </section>
          )}

          {!isImpersonating && missing.length > 0 && (
            <form onSubmit={ask} className={`${box} space-y-3`} aria-label="Ask for a page" noValidate>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">Ask for a page</h2>
              <div className="flex flex-wrap gap-2">
                <select aria-label="Page" value={pageKey} onChange={(e) => setPageKey(e.target.value)} className={`${control} min-w-[200px]`}>
                  <option value="">Choose a page</option>
                  {missing.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
                </select>
                <input aria-label="Why do you need it?" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} placeholder="Why do you need it? (not needed)" className={`${control} min-w-0 flex-1 basis-60`} />
                <button type="submit" className={mainBtn}><Send size={15} aria-hidden="true" /> Ask my admin</button>
              </div>
            </form>
          )}

          {data.mine.length > 0 && (
            <section aria-label="Your requests" className={box}>
              <h2 className="mb-3 text-base font-bold text-slate-900 dark:text-white">Your requests</h2>
              <ul className="divide-y divide-slate-100 text-sm dark:divide-[#2A3042]">
                {data.mine.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center gap-2 py-2">
                    <span className="font-semibold text-slate-900 dark:text-white">{r.pageLabel}</span><Tag s={r.status} />
                    {r.note && <span className="text-slate-600 dark:text-slate-400">“{r.note}”</span>}
                    <span className="ml-auto text-xs text-slate-500">{when(r.decidedAt || r.createdAt)}</span>
                    {r.status === 'pending' && !isImpersonating && <button type="button" onClick={() => accessRequestsApi.cancel(r.id).then(changed).catch((e) => setError(serverMessage(e, 'It could not be cancelled.')))} className="text-xs font-bold text-slate-600 hover:underline dark:text-slate-300">Cancel</button>}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {data.decides && extra.length > 0 && (
            <section aria-label="Extra pages given" className={box}>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">Extra pages given</h2>
              <p className="mb-3 text-xs text-slate-500 dark:text-slate-400">Pages these people can open on top of their role. Press × to take one back.</p>
              <ul className="divide-y divide-slate-100 text-sm dark:divide-[#2A3042]">
                {extra.map((x) => (
                  <li key={x.id} className="flex flex-wrap items-center gap-2 py-2">
                    <span className="font-semibold text-slate-900 dark:text-white">{x.name}</span>
                    <span className="text-xs text-slate-500">{ROLE_LABELS[x.role] || x.role.replace(/_/g, ' ')}</span>
                    <span className="flex flex-wrap gap-1.5">
                      {x.pages.map((k) => (
                        <span key={k} className="inline-flex items-center gap-1 rounded-full bg-blue-50 py-0.5 pl-2.5 pr-1 text-xs font-semibold text-blue-800 dark:bg-blue-500/15 dark:text-blue-200">
                          {COMPANY_PAGE_REGISTRY[k]?.label || k}
                          <button type="button" onClick={() => void removeExtra(x, k)} aria-label={`Take back ${COMPANY_PAGE_REGISTRY[k]?.label || k} from ${x.name}`} className="rounded-full p-0.5 hover:bg-blue-100 dark:hover:bg-white/10"><X size={12} aria-hidden="true" /></button>
                        </span>
                      ))}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {data.decides && data.done.length > 0 && (
            <section aria-label="Decided" className={box}>
              <h2 className="mb-3 text-base font-bold text-slate-900 dark:text-white">Decided</h2>
              <ul className="divide-y divide-slate-100 text-sm dark:divide-[#2A3042]">
                {data.done.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center gap-2 py-2">
                    <span className="text-slate-900 dark:text-white">{r.kind === 'crm_team' ? 'The CRM team asked to enter' : <>{r.userName} asked for <b>{r.pageLabel}</b></>}</span><Tag s={r.status} />
                    {r.decidedBy && <span className="text-slate-500">by {r.decidedBy}</span>}
                    <span className="ml-auto text-xs text-slate-500">{r.decidedAt ? when(r.decidedAt) : ''}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </div>
  );
}

function Decide({ r, onDone, onError }: { r: Req; onDone: () => void; onError: (m: string) => void }) {
  const [note, setNote] = useState('');
  const [mode, setMode] = useState(r.mode || 'look');
  const [hours, setHours] = useState(r.hours || 24);
  const [busy, setBusy] = useState(false);
  const [info, setInfo] = useState('');
  const go = async (yes: boolean) => {
    setBusy(true); onError('');
    try {
      const { data } = yes ? await accessRequestsApi.accept(r.id, { ...(note.trim() ? { note: note.trim() } : {}), ...(r.kind === 'crm_team' ? { mode, hours } : {}) }) : await accessRequestsApi.decline(r.id, note.trim() ? { note: note.trim() } : {});
      if (data?.hiddenForCompany) { setInfo(`Accepted. But "${r.pageLabel}" is turned off for the whole company (Settings > Pages to show), so they still cannot see it.`); setTimeout(onDone, 4000); } else onDone();
    } catch (e) { onError(serverMessage(e, 'It could not be saved.')); } finally { setBusy(false); }
  };
  const team = r.kind === 'crm_team';
  return (
    <li className={`rounded-xl border p-4 ${team ? 'border-blue-200 bg-blue-50/50 dark:border-blue-500/30 dark:bg-blue-500/5' : 'border-slate-200 dark:border-[#2A3042]'}`}>
      <div className="flex flex-wrap items-start gap-3">
        <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${team ? 'bg-crm-blue text-white' : 'bg-slate-100 text-slate-600 dark:bg-white/10 dark:text-slate-300'}`} aria-hidden="true">{team ? <Headset size={17} /> : <KeyRound size={17} />}</span>
        <div className="min-w-0 flex-1 text-sm">
          <p className="font-bold text-slate-900 dark:text-white">{team ? 'The CRM team asks to enter your company' : <>{r.userName} asks for <span className="text-crm-blue">{r.pageLabel}</span></>}</p>
          {r.reason && <p className="mt-1 whitespace-pre-wrap text-slate-700 dark:text-slate-300">{team ? 'To look at: ' : 'Why: '}{r.reason}</p>}
          <p className="mt-0.5 text-xs text-slate-500">{when(r.createdAt)}{team && r.mode ? ` · they ask: ${r.mode === 'look' ? 'look only' : 'can fix'}, ${LONG[r.hours || 24]}` : ''}</p>
        </div>
      </div>
      {team && (
        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
          <span className="font-semibold text-slate-600 dark:text-slate-400">You allow:</span>
          <div className={seg} role="radiogroup" aria-label="What may they do?">
            {[['look', 'Look only', Eye], ['fix', 'Can fix', Wrench]].map(([k, l, I]: any) => <button key={k} type="button" role="radio" aria-checked={mode === k} onClick={() => setMode(k)} className={segBtn(mode === k)}><I size={12} aria-hidden="true" /> {l}</button>)}
          </div>
          <div className={seg} role="radiogroup" aria-label="For how long?">
            {[1, 24, 72, 168].map((h) => <button key={h} type="button" role="radio" aria-checked={hours === h} aria-label={LONG[h]} onClick={() => setHours(h)} className={segBtn(hours === h)}>{h === 1 ? '1 h' : LONG[h]}</button>)}
          </div>
        </div>
      )}
      {info ? <p role="status" className="mt-3 text-sm font-semibold text-amber-700 dark:text-amber-300">{info}</p> : (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <input aria-label="Answer (not needed)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="Answer (not needed)" className={`${control} min-w-0 flex-1 basis-48`} />
          <button type="button" disabled={busy} onClick={() => void go(false)} className={plainBtn}><X size={15} aria-hidden="true" /> Decline</button>
          <button type="button" disabled={busy} onClick={() => void go(true)} className={mainBtn}><Check size={15} aria-hidden="true" /> Accept</button>
        </div>
      )}
    </li>
  );
}
