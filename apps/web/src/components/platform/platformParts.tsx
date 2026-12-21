/** Pieces used by several platform pages: dates, the trial tag, and the Notes and Trial windows */
import React, { useEffect, useState } from 'react';
import { NotebookPen, Timer } from 'lucide-react';
import { AccessibleModal } from '../common/AccessibleModal';
import { askConfirm } from '../common/ConfirmDialog';
import { control, mainBtn, plainBtn } from '../inventory/inventoryUi';
import { serverMessage } from '../../utils/billTotals';
import { platformAccessRequestsApi, platformApi, signupsApi } from '../../services/api';

export const DAY = 86400000;
export const day = (d: string | Date) => new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
export const ago = (d: string | null) => {
  if (!d) return 'never';
  const n = Math.floor((Date.now() - new Date(d).getTime()) / DAY);
  return n <= 0 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago`;
};
export const trialLeft = (c: { trialEndsAt: string | null }) => (c.trialEndsAt ? Math.ceil((new Date(c.trialEndsAt).getTime() - Date.now()) / DAY) : null);

export interface Note { id?: string; text: string; authorName: string; createdAt: string; nextCallAt?: string | null }
export interface TrialCompany { id: string; name: string; trialEndsAt: string | null }

export function TrialTag({ s }: { s: { trialEndsAt: string | null } }) {
  const l = trialLeft(s);
  const [look, words] =
    l === null ? ['bg-slate-200 text-slate-800 dark:bg-white/10 dark:text-slate-200', 'Full account']
    : l <= 0 ? ['bg-rose-100 text-rose-800 dark:bg-rose-500/15 dark:text-rose-300', `Trial ended ${ago(s.trialEndsAt)}`]
    : l <= 3 ? ['bg-amber-100 text-amber-900 dark:bg-amber-500/15 dark:text-amber-300', `Trial: ${l} ${l === 1 ? 'day' : 'days'} left`]
    : ['bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300', `Trial: ${l} days left`];
  return <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-bold ${look}`}>{words}</span>;
}

export function NotesWindow({ s, onClose, onSaved }: { s: TrialCompany; onClose: () => void; onSaved: () => void }) {
  const [notes, setNotes] = useState<Note[] | null>(null);
  const [text, setText] = useState('');
  const [next, setNext] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { signupsApi.notes(s.id).then((r) => setNotes(r.data.items)).catch((e) => setError(serverMessage(e, 'The notes could not be loaded.'))); }, [s.id]);
  const today = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  const save = async () => {
    if (!text.trim()) return setError('Write the note.');
    setBusy(true);
    try {
      const r = await signupsApi.addNote(s.id, { text: text.trim(), ...(next ? { nextCallAt: new Date(`${next}T10:00:00`).toISOString() } : {}) });
      setNotes(r.data.items); setText(''); setNext(''); setError(''); onSaved();
    } catch (e) {
      setError(serverMessage(e, 'The note could not be saved.'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <AccessibleModal isOpen onClose={onClose} title="Notes" subtitle={`${s.name}. Only the platform team sees them.`} icon={<NotebookPen size={18} />} maxWidth="max-w-lg" isDirty={Boolean(text.trim())}>
      <div className="space-y-4 p-4 text-sm text-slate-900 dark:text-slate-100 sm:p-5">
        <div className="space-y-2">
          <label htmlFor="su-note" className="block font-bold">New note</label>
          <textarea id="su-note" rows={3} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} placeholder="For example: Called. Wants GST invoices. Call again after the trial." className={`${control} w-full`} />
          <label htmlFor="su-next" className="block font-semibold">Call again on (if needed)</label>
          <input id="su-next" type="date" min={today} value={next} onChange={(e) => setNext(e.target.value)} className={control} />
          {error && <p role="alert" className="font-semibold text-red-700 dark:text-red-400">{error}</p>}
          <div className="flex justify-end gap-2"><button type="button" onClick={onClose} className={plainBtn}>Close</button><button type="button" disabled={busy} onClick={() => void save()} className={mainBtn}>Save the note</button></div>
        </div>
        <div className="border-t border-slate-200 pt-3 dark:border-[#2A3042]">
          <h3 className="mb-2 font-bold">Earlier notes</h3>
          {notes === null ? <p className="text-slate-600 dark:text-slate-400">Loading</p> : notes.length === 0 ? <p className="text-slate-600 dark:text-slate-400">No notes yet.</p> : (
            <ul className="space-y-2">
              {notes.map((n) => (
                <li key={n.id} className="rounded-lg bg-slate-50 px-3 py-2 dark:bg-white/5">
                  <p className="whitespace-pre-wrap break-words">{n.text}</p>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{n.authorName}, {day(n.createdAt)}{n.nextCallAt ? ` · call again ${day(n.nextCallAt)}` : ''}</p>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </AccessibleModal>
  );
}

export function TrialWindow({ s, onClose, onSaved }: { s: TrialCompany; onClose: () => void; onSaved: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [date, setDate] = useState('');
  const from = Math.max(Date.now(), s.trialEndsAt ? new Date(s.trialEndsAt).getTime() : 0);
  const today = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  const change = async (end: Date | null) => {
    const words = end ? `The trial of ${s.name} will end on ${day(end)}.` : `${s.name} becomes a full account. Its trial ends now and has no end date.`;
    if (!(await askConfirm({ title: end ? 'Change the trial' : 'Make it a full account', text: words, yes: end ? 'Change the trial' : 'Make it a full account' }))) return;
    setBusy(true);
    try {
      await platformApi.updateTenant(s.id, { trialEndsAt: end ? end.toISOString() : null });
      onSaved(); onClose();
    } catch (e) {
      setError(serverMessage(e, 'The trial could not be changed.'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <AccessibleModal isOpen onClose={onClose} title="Trial" subtitle={s.name} icon={<Timer size={18} />} maxWidth="max-w-md">
      <div className="space-y-4 p-4 text-sm text-slate-900 dark:text-slate-100 sm:p-5">
        <p><TrialTag s={s} />{s.trialEndsAt && <span className="ml-2">Ends {day(s.trialEndsAt)}</span>}</p>
        <div>
          <p className="mb-2 font-bold">Give more days</p>
          <div className="flex flex-wrap gap-2">
            {[7, 14, 30].map((n) => <button key={n} type="button" disabled={busy} onClick={() => void change(new Date(from + n * DAY))} className={plainBtn}>+{n} days</button>)}
          </div>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <label className="block"><span className="mb-1 block font-semibold">Or end on</span><input type="date" min={today} value={date} onChange={(e) => setDate(e.target.value)} className={control} /></label>
          <button type="button" disabled={busy || !date} onClick={() => void change(new Date(`${date}T23:59:00`))} className={plainBtn}>Use this date</button>
        </div>
        {s.trialEndsAt && (
          <div className="border-t border-slate-200 pt-3 dark:border-[#2A3042]">
            <p className="mb-2 text-slate-700 dark:text-slate-300">They paid, or you want no end date:</p>
            <button type="button" disabled={busy} onClick={() => void change(null)} className={mainBtn}>Make it a full account</button>
          </div>
        )}
        {error && <p role="alert" className="font-semibold text-red-700 dark:text-red-400">{error}</p>}
      </div>
    </AccessibleModal>
  );
}

/** Whether the company lets the CRM team in (Login As), and why */
export function AccessNote({ c }: { c: { id?: string; supportAccessUntil?: string | null; supportAccessByName?: string | null; supportAccessReason?: string | null; supportAccessMode?: string | null } }) {
  const open = Boolean(c.supportAccessUntil && new Date(c.supportAccessUntil).getTime() > Date.now());
  return open ? (
    <div className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm text-emerald-900 dark:border-emerald-500/40 dark:bg-emerald-500/10 dark:text-emerald-100">
      <p className="font-bold">Access given until {new Date(c.supportAccessUntil!).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}{c.supportAccessByName ? ` by ${c.supportAccessByName}` : ''}</p>
      <p className="mt-0.5 font-semibold">{c.supportAccessMode === 'look' ? 'Look only: you can see everything, but not change anything.' : 'You may fix things (never passwords, two-step sign-in, email or phone).'}</p>
      {c.supportAccessReason && <p className="mt-0.5 break-words">The problem: {c.supportAccessReason}</p>}
    </div>
  ) : (
    <div className="space-y-2">
      <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700 dark:bg-white/5 dark:text-slate-300">No access given: Login As needs the company to give access first (their Settings, then Help, then Access), or ask them below.</p>
      {c.id && <AskAccess tenantId={c.id} />}
    </div>
  );
}

const LONG: Record<number, string> = { 1: '1 hour', 24: '1 day', 72: '3 days', 168: '7 days' };
interface AskReq { id: string; status: string; reason: string | null; mode: string | null; hours: number | null; note: string | null; decidedBy: string | null; decidedAt: string | null; createdAt: string }

/** The CRM team asks the company to let it in; shows the last request and its answer */
export function AskAccess({ tenantId }: { tenantId: string }) {
  const [last, setLast] = useState<AskReq | null | undefined>(undefined);
  const [open, setOpen] = useState(false);
  const [problem, setProblem] = useState('');
  const [mode, setMode] = useState<'look' | 'fix'>('look');
  const [hours, setHours] = useState(24);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { platformAccessRequestsApi.latest(tenantId).then((r) => setLast(r.data || null)).catch(() => setLast(undefined)); }, [tenantId]); // refused (no Login As right): nothing to show
  const when = (d: string) => new Date(d).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit' });
  const send = async () => {
    if (problem.trim().length < 5) return setError('Write what you want to look at (at least 5 letters).');
    setBusy(true); setError('');
    try { setLast((await platformAccessRequestsApi.ask(tenantId, { problem: problem.trim(), mode, hours })).data); setOpen(false); setProblem(''); } catch (e) { setError(serverMessage(e, 'The request could not be sent.')); } finally { setBusy(false); }
  };
  const seg = 'inline-flex rounded-lg border border-slate-300 bg-slate-50 p-0.5 dark:border-[#2A3042] dark:bg-[#12151F]';
  const segBtn = (on: boolean) => `rounded-md px-2.5 py-1 text-xs font-semibold ${on ? 'bg-crm-blue !text-white' : 'text-slate-600 dark:text-slate-400'}`;
  const waiting = last?.status === 'pending';
  return (
    <div className="space-y-2 text-sm">
      {last && (
        <p className={`rounded-lg px-3 py-2 ${waiting ? 'bg-amber-50 text-amber-900 dark:bg-amber-500/10 dark:text-amber-200' : last.status === 'declined' ? 'bg-rose-50 text-rose-900 dark:bg-rose-500/10 dark:text-rose-200' : 'bg-slate-50 text-slate-700 dark:bg-white/5 dark:text-slate-300'}`} role="status">
          {waiting ? `You asked on ${when(last.createdAt)} (${last.mode === 'look' ? 'look only' : 'can fix'}, ${LONG[last.hours || 24]}). Waiting for their admin.`
            : last.status === 'declined' ? `Declined${last.decidedBy ? ` by ${last.decidedBy}` : ''} on ${when(last.decidedAt || last.createdAt)}.${last.note ? ` Their answer: ${last.note}` : ''}`
            : last.status === 'accepted' ? `Your last request was accepted${last.decidedBy ? ` by ${last.decidedBy}` : ''} on ${when(last.decidedAt || last.createdAt)}.` : `Your last request was ${last.status}.`}
        </p>
      )}
      {!waiting && !open && last !== undefined && <button type="button" onClick={() => setOpen(true)} className={plainBtn}>Ask for access</button>}
      {open && (
        <div className="space-y-2 rounded-lg border border-slate-200 p-3 dark:border-[#2A3042]" role="group" aria-label="Ask for access">
          <label htmlFor={`ask-${tenantId}`} className="block text-xs font-semibold text-slate-700 dark:text-slate-300">What do you want to look at? (the company admin reads this)</label>
          <textarea id={`ask-${tenantId}`} rows={2} maxLength={1000} value={problem} onChange={(e) => setProblem(e.target.value)} placeholder="For example: the invoice dates they wrote about in their chat" className={`${control} w-full`} />
          <div className="flex flex-wrap items-center gap-2">
            <div className={seg} role="radiogroup" aria-label="What may you do?">
              {(['look', 'fix'] as const).map((k) => <button key={k} type="button" role="radio" aria-checked={mode === k} onClick={() => setMode(k)} className={segBtn(mode === k)}>{k === 'look' ? 'Look only' : 'Can fix'}</button>)}
            </div>
            <div className={seg} role="radiogroup" aria-label="For how long?">
              {[1, 24, 72, 168].map((h) => <button key={h} type="button" role="radio" aria-checked={hours === h} aria-label={LONG[h]} onClick={() => setHours(h)} className={segBtn(hours === h)}>{h === 1 ? '1 h' : LONG[h]}</button>)}
            </div>
          </div>
          {error && <p role="alert" className="text-xs font-semibold text-red-700 dark:text-red-400">{error}</p>}
          <div className="flex justify-end gap-2"><button type="button" onClick={() => setOpen(false)} className={plainBtn}>Cancel</button><button type="button" disabled={busy} onClick={() => void send()} className={mainBtn}>{busy ? 'Sending' : 'Send the request'}</button></div>
        </div>
      )}
    </div>
  );
}
export const accessOpen = (c: { supportAccessUntil?: string | null }) => Boolean(c.supportAccessUntil && new Date(c.supportAccessUntil).getTime() > Date.now());
