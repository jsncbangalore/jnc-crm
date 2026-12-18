/**
 * Settings > Help > Give the CRM team access.
 * An administrator writes what the problem is and for how long; the CRM team can then enter the company (and only then).
 * While they are inside they cannot touch passwords, two-step sign-in, email or phone. Every visit is listed here.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, KeyRound, ShieldCheck, ShieldOff } from 'lucide-react';
import { PageTitle } from '../components/settings/PageTitle';
import { askConfirm } from '../components/common/ConfirmDialog';
import { control, mainBtn } from '../components/inventory/inventoryUi';
import { serverMessage } from '../utils/billTotals';
import api from '../services/api';

interface Status {
  open: boolean; until: string | null; given: string | null; byName: string | null; problem: string | null; mayChange: boolean;
  history: { id: string; what: 'visit' | 'given' | 'stopped'; who: string | null; at: string }[];
}
const TIMES = [[1, '1 hour'], [24, '1 day'], [72, '3 days'], [168, '7 days']] as const;
const when = (d: string) => new Date(d).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const box = 'rounded-2xl border border-slate-200 bg-white p-5 dark:border-[#2A3042] dark:bg-[#181B26]';

export default function SupportAccessPage() {
  const [s, setS] = useState<Status | null>(null);
  const [error, setError] = useState('');
  const [hours, setHours] = useState(24);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => { api.get('/support-access').then((r) => { setS(r.data); setError(''); }).catch((e) => setError(serverMessage(e, 'This could not be loaded.'))); }, []);
  useEffect(load, [load]);

  const give = async (e: React.FormEvent) => {
    e.preventDefault();
    if (problem.trim().length < 5) return setError('Write what the problem is, so the CRM team knows what to look at.');
    setBusy(true); setError('');
    try { setS((await api.post('/support-access', { hours, problem: problem.trim() })).data); setProblem(''); } catch (err) { setError(serverMessage(err, 'Access could not be given.')); } finally { setBusy(false); }
  };
  const stop = async () => {
    if (!(await askConfirm({ title: 'Stop the access', text: 'The CRM team leaves your company at once, also in the middle of a visit.', yes: 'Stop access now', danger: true }))) return;
    setBusy(true);
    try { setS((await api.delete('/support-access')).data); } catch (err) { setError(serverMessage(err, 'The access could not be stopped.')); } finally { setBusy(false); }
  };

  return (
    <div className="space-y-6">
      <Link to="/settings/help" className="inline-flex items-center gap-1 text-sm font-bold text-crm-blue hover:underline"><ChevronLeft size={16} aria-hidden="true" /> Help</Link>
      <PageTitle title="Give the CRM team access" text="Let the CRM team look inside your company to find a problem. Only for the time you choose, and you can stop it at any time." />
      {error && <p role="alert" className="text-sm font-semibold text-red-700 dark:text-red-400">{error}</p>}
      {!s ? <p className="text-sm text-slate-600 dark:text-slate-400">Loading</p> : (
        <>
          <section aria-label="Access now" className={`${box} ${s.open ? 'border-emerald-300 dark:border-emerald-500/40' : ''}`}>
            <div className="flex items-start gap-3">
              <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${s.open ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300' : 'bg-slate-100 text-slate-600 dark:bg-white/10 dark:text-slate-300'}`}>{s.open ? <ShieldCheck size={20} aria-hidden="true" /> : <ShieldOff size={20} aria-hidden="true" />}</span>
              <div className="min-w-0 flex-1 text-sm">
                {s.open ? (
                  <>
                    <p className="text-base font-bold text-slate-900 dark:text-white">The CRM team can enter until {when(s.until!)}</p>
                    <p className="mt-1 text-slate-700 dark:text-slate-300">Given by {s.byName} on {when(s.given!)}.</p>
                    <p className="mt-2 rounded-lg bg-slate-50 px-3 py-2 text-slate-800 dark:bg-white/5 dark:text-slate-200"><span className="font-semibold">The problem:</span> {s.problem}</p>
                  </>
                ) : <p className="text-base font-bold text-slate-900 dark:text-white">The CRM team cannot enter your company now.</p>}
                <p className="mt-2 text-slate-600 dark:text-slate-400">While they are inside, they cannot change passwords, two-step sign-in, email or phone, or sign anyone out.</p>
              </div>
            </div>
            {s.open && s.mayChange && <div className="mt-4 flex justify-end"><button type="button" disabled={busy} onClick={() => void stop()} className="rounded-lg bg-red-600 px-4 py-2 text-sm font-bold text-white hover:bg-red-700 disabled:opacity-50">Stop access now</button></div>}
          </section>

          {!s.open && (s.mayChange ? (
            <form onSubmit={give} className={`${box} space-y-4`} noValidate>
              <div>
                <label htmlFor="access-problem" className="mb-1 block text-sm font-bold text-slate-900 dark:text-white">What is the problem?</label>
                <textarea id="access-problem" rows={4} maxLength={1000} value={problem} onChange={(e) => setProblem(e.target.value)} placeholder="For example: the invoice PDF shows the wrong date" className={`${control} w-full`} />
              </div>
              <fieldset>
                <legend className="mb-2 text-sm font-bold text-slate-900 dark:text-white">For how long?</legend>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {TIMES.map(([h, l]) => (
                    <label key={h} className={`flex min-h-[44px] cursor-pointer items-center justify-center rounded-xl border text-sm font-semibold ${hours === h ? 'border-crm-blue bg-crm-blue/10 text-crm-blue dark:text-white' : 'border-slate-300 text-slate-800 dark:border-[#2A3042] dark:text-slate-200'}`}>
                      <input type="radio" name="hours" checked={hours === h} onChange={() => setHours(h)} className="sr-only" /> {l}
                    </label>
                  ))}
                </div>
              </fieldset>
              <div className="flex justify-end"><button type="submit" disabled={busy} className={mainBtn}><KeyRound size={15} aria-hidden="true" /> {busy ? 'Giving access' : 'Give access'}</button></div>
            </form>
          ) : <p className={`${box} text-sm text-slate-700 dark:text-slate-300`}>Only an administrator of your company can give the CRM team access. Ask your administrator.</p>)}

          <section aria-label="What happened" className={box}>
            <h2 className="mb-3 text-base font-bold text-slate-900 dark:text-white">What happened</h2>
            {s.history.length === 0 ? <p className="text-sm text-slate-600 dark:text-slate-400">Nothing yet.</p> : (
              <ul className="divide-y divide-slate-100 text-sm dark:divide-[#2A3042]">
                {s.history.map((h) => (
                  <li key={h.id} className="flex flex-wrap justify-between gap-2 py-2">
                    <span className="text-slate-900 dark:text-slate-100">{h.what === 'visit' ? `${h.who || 'The CRM team'} of the CRM team entered your company` : h.what === 'given' ? `${h.who} gave the CRM team access` : `${h.who} stopped the access`}</span>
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
