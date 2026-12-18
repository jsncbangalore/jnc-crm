/**
 * Automations of the platform team: ready-made emails that go out by themselves once switched on.
 * Each card says who gets it, who would get it right now, and what was sent. All start switched off.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { Bot, Mail, Play, Send } from 'lucide-react';
import { PageHeader } from '../components/platform/PageHeader';
import { Rules } from '../components/platform/Rules';
import { askConfirm } from '../components/common/ConfirmDialog';
import { control, plainBtn } from '../components/inventory/inventoryUi';
import { serverMessage } from '../utils/billTotals';
import api from '../services/api';

interface Sent { id: string; to: string; subject: string; status: string; error: string | null; createdAt: string }
interface Automation {
  key: string; title: string; text: string; to: string; enabled: boolean; settings: Record<string, number>;
  updatedByName: string | null; updatedAt: string | null; next: { to: string; subject: string }[]; sent: Sent[];
}
const when = (d: string) => new Date(d).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
const STATUS: Record<string, string> = { sent: 'Sent', failed: 'Not sent', test: 'Test' };

export default function PlatformAutomationsPage() {
  const [list, setList] = useState<Automation[] | null>(null);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState('');
  const [checked, setChecked] = useState(0);
  const load = useCallback(() => {
    api.get('/platform/automations').then((r) => { setList(r.data); setError(''); }).catch((e) => setError(serverMessage(e, 'The automations could not be loaded.')));
  }, []);
  useEffect(load, [load]);

  const save = async (a: Automation, enabled: boolean, settings = a.settings) => {
    if (enabled && !a.enabled && !(await askConfirm({ title: `Switch on "${a.title}"`, text: `From now on these emails go out by themselves. ${a.next.length ? `${a.next.length} would go right away at the next check.` : 'None is due right now.'} You can switch it off at any time.`, yes: 'Switch on' }))) return;
    setBusy(a.key);
    try {
      setList((await api.put(`/platform/automations/${a.key}`, { enabled, settings })).data);
      setNote(`${a.title} is ${enabled ? 'on' : 'off'}.`);
    } catch (e) {
      setError(serverMessage(e, 'The automation could not be changed.'));
    } finally {
      setBusy('');
    }
  };
  const checkNow = async () => {
    setBusy('check');
    try {
      const { data } = await api.post('/platform/automations/check-now');
      setNote(data.sent || data.failed || data.rules ? `Checked: ${data.sent} sent${data.failed ? `, ${data.failed} not sent` : ''}${data.rules ? `, ${data.rules} done by your rules` : ''}.` : 'Checked: nothing was due.');
      load();
      setChecked((n) => n + 1);
    } catch (e) {
      setError(serverMessage(e, 'The check did not run.'));
    } finally {
      setBusy('');
    }
  };
  const test = async (a: Automation) => {
    setBusy('test' + a.key);
    try {
      const { data } = await api.post(`/platform/automations/${a.key}/test`);
      setNote(data.sent ? `A test was sent to ${data.to}.` : `The test to ${data.to} could not be sent. Check the mail settings of the server.`);
      load();
    } catch (e) {
      setError(serverMessage(e, 'The test was not sent.'));
    } finally {
      setBusy('');
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader title="Automations" text="Emails that go out by themselves. They are checked every 15 minutes; each email goes only once.">
        <button type="button" onClick={() => void checkNow()} disabled={busy === 'check'} className={plainBtn}><Play size={15} aria-hidden="true" /> {busy === 'check' ? 'Checking' : 'Check now'}</button>
      </PageHeader>
      {note && <p role="status" className="rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-2.5 text-sm font-semibold text-emerald-900 dark:border-emerald-500/40 dark:bg-emerald-500/10 dark:text-emerald-200">{note}</p>}
      {error && <p role="alert" className="text-sm font-semibold text-red-700 dark:text-red-400">{error}</p>}
      {list === null ? <p className="text-sm text-slate-600 dark:text-slate-400">Loading</p> : (
        <div className="grid gap-4 lg:grid-cols-2">
          {list.map((a) => (
            <section key={a.key} aria-label={a.title} className="flex flex-col rounded-xl border border-slate-200 bg-white p-4 dark:border-[#2A3042] dark:bg-[#181B26]">
              <div className="flex items-start gap-3">
                <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${a.enabled ? 'bg-crm-blue/10 text-crm-blue' : 'bg-slate-100 text-slate-500 dark:bg-white/10'}`}><Bot size={18} aria-hidden="true" /></span>
                <div className="min-w-0 flex-1">
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">{a.title}</h2>
                  <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-400">{a.text}</p>
                  <p className="mt-1 text-xs font-semibold text-slate-500 dark:text-slate-400">To: {a.to}</p>
                </div>
                <button type="button" role="switch" aria-checked={a.enabled} aria-label={`${a.title} ${a.enabled ? 'on' : 'off'}`} disabled={busy === a.key} onClick={() => void save(a, !a.enabled)}
                  className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${a.enabled ? 'bg-crm-blue' : 'bg-slate-300 dark:bg-white/20'}`}>
                  <span className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-all ${a.enabled ? 'left-6' : 'left-1'}`} />
                </button>
              </div>
              {'days' in a.settings && (
                <label className="mt-3 flex flex-wrap items-center gap-2 text-sm text-slate-700 dark:text-slate-300">Nobody signed in for
                  <input type="number" min={2} max={60} defaultValue={a.settings.days} aria-label="Days" onBlur={(e) => { const d = Number(e.target.value); if (d !== a.settings.days && d >= 2 && d <= 60) void save(a, a.enabled, { days: d }); }} className={`${control} w-20`} /> days
                </label>
              )}
              <details className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-sm dark:bg-white/5">
                <summary className="cursor-pointer font-semibold text-slate-800 dark:text-slate-200">{a.next.length ? `${a.next.length} ${a.next.length === 1 ? 'email' : 'emails'} due now${a.enabled ? '' : ' if it were on'}` : 'Nothing due right now'}</summary>
                <ul className="mt-2 space-y-1">{a.next.slice(0, 20).map((m, i) => <li key={i} className="break-words text-slate-700 dark:text-slate-300"><Mail size={12} className="mr-1 inline" aria-hidden="true" />{m.to}: {m.subject}</li>)}</ul>
              </details>
              <details className="mt-2 rounded-lg bg-slate-50 px-3 py-2 text-sm dark:bg-white/5">
                <summary className="cursor-pointer font-semibold text-slate-800 dark:text-slate-200">Last emails ({a.sent.length})</summary>
                {a.sent.length === 0 ? <p className="mt-2 text-slate-600 dark:text-slate-400">None yet.</p> : (
                  <ul className="mt-2 space-y-1">{a.sent.map((s) => <li key={s.id} className="break-words text-slate-700 dark:text-slate-300"><span className={`mr-1 rounded px-1.5 text-xs font-bold ${s.status === 'failed' ? 'bg-rose-100 text-rose-800 dark:bg-rose-500/15 dark:text-rose-300' : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300'}`}>{STATUS[s.status] || s.status}</span>{when(s.createdAt)} · {s.to}: {s.subject}{s.error ? ` (${s.error})` : ''}</li>)}</ul>
                )}
              </details>
              <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-3">
                <span className="text-xs text-slate-500 dark:text-slate-400">{a.updatedByName ? `Changed by ${a.updatedByName}, ${when(a.updatedAt!)}` : 'Never switched on'}</span>
                <button type="button" onClick={() => void test(a)} disabled={busy === 'test' + a.key} className={plainBtn}><Send size={14} aria-hidden="true" /> Send me a test</button>
              </div>
            </section>
          ))}
        </div>
      )}
      <Rules onNote={setNote} version={checked} />
    </div>
  );
}
