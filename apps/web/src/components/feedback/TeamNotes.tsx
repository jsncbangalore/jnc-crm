/**
 * Platform Feedback: the team's own notes on one chat. What happened, what is next, and by when.
 * The person never sees them. Closed it shows one line; open it can be changed and saved.
 */
import React, { useEffect, useState } from 'react';
import { ChevronDown, ClipboardList } from 'lucide-react';
import { platformFeedbackApi } from '../../services/api';
import { serverMessage } from '../../utils/billTotals';

export interface Notes { id: string; teamSummary?: string | null; teamNext?: string | null; teamNextAt?: string | null; teamNotesBy?: string | null; teamNotesAt?: string | null }

const day = (d: string) => new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
export const isDue = (d?: string | null) => Boolean(d && new Date(d).getTime() < new Date(new Date().toDateString()).getTime() + 86400000);

export default function TeamNotes({ chat, onSaved }: { chat: Notes; onSaved: (c: any) => void }) {
  const has = Boolean(chat.teamSummary || chat.teamNext || chat.teamNextAt);
  const [open, setOpen] = useState(false);
  const [summary, setSummary] = useState(chat.teamSummary || '');
  const [next, setNext] = useState(chat.teamNext || '');
  const [nextAt, setNextAt] = useState(chat.teamNextAt ? chat.teamNextAt.slice(0, 10) : '');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  // another chat, or saved elsewhere: start from what is saved
  useEffect(() => { setSummary(chat.teamSummary || ''); setNext(chat.teamNext || ''); setNextAt(chat.teamNextAt ? chat.teamNextAt.slice(0, 10) : ''); setMsg(''); }, [chat.id, chat.teamNotesAt]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => setOpen(false), [chat.id]);

  const save = async () => {
    setBusy(true); setMsg('');
    try { onSaved((await platformFeedbackApi.notes(chat.id, { summary: summary.trim(), next: next.trim(), nextAt })).data); setMsg('Saved.'); setOpen(false); } catch (e) { setMsg(serverMessage(e, 'The notes could not be saved.')); } finally { setBusy(false); }
  };
  const changed = summary !== (chat.teamSummary || '') || next !== (chat.teamNext || '') || nextAt !== (chat.teamNextAt ? chat.teamNextAt.slice(0, 10) : '');

  return (
    <section aria-label="Team notes" className="border-b border-slate-200 bg-amber-50/60 px-3 py-2 dark:border-[#2A3042] dark:bg-amber-500/5">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex w-full items-center gap-2 text-left text-xs">
        <ClipboardList size={14} className="shrink-0 text-amber-600" aria-hidden="true" />
        <span className="font-bold text-slate-900 dark:text-white">Team notes</span>
        <span className="min-w-0 flex-1 truncate text-slate-600 dark:text-slate-400">
          {has ? <>{chat.teamNext ? `Next: ${chat.teamNext}` : chat.teamSummary}{chat.teamNextAt && <b className={isDue(chat.teamNextAt) ? 'text-red-600' : ''}> · by {day(chat.teamNextAt)}</b>}</> : 'What happened, what is next (only the team sees them)'}
        </span>
        {msg === 'Saved.' && !open && <span role="status" className="font-semibold text-emerald-700 dark:text-emerald-400">Saved</span>}
        <ChevronDown size={15} className={`shrink-0 text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>
      {open && (
        <div className="mt-2 space-y-2 pb-1">
          <div>
            <label htmlFor="tn-summary" className="mb-0.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">What happened</label>
            <textarea id="tn-summary" rows={2} maxLength={4000} value={summary} onChange={(e) => setSummary(e.target.value)} placeholder="For example: GST state was wrong in Company details; fixed it with them" className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm dark:border-[#2A3042] dark:bg-[#12151F] dark:text-white" />
          </div>
          <div className="flex flex-wrap gap-2">
            <div className="min-w-0 flex-1 basis-56">
              <label htmlFor="tn-next" className="mb-0.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">What is next</label>
              <input id="tn-next" maxLength={500} value={next} onChange={(e) => setNext(e.target.value)} placeholder="For example: call to check the next invoice" className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm dark:border-[#2A3042] dark:bg-[#12151F] dark:text-white" />
            </div>
            <div>
              <label htmlFor="tn-date" className="mb-0.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">By when</label>
              <input id="tn-date" type="date" value={nextAt} onChange={(e) => setNextAt(e.target.value)} className="h-9 rounded-lg border border-slate-300 bg-white px-2 text-sm dark:border-[#2A3042] dark:bg-[#12151F] dark:text-white" />
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            {chat.teamNotesAt && <span className="mr-auto text-xs text-slate-500">Last saved by {chat.teamNotesBy} on {day(chat.teamNotesAt)}</span>}
            {msg && msg !== 'Saved.' && <span role="alert" className="text-xs font-semibold text-red-700 dark:text-red-400">{msg}</span>}
            <button type="button" onClick={() => setOpen(false)} className="rounded-lg px-3 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/5">Close</button>
            <button type="button" disabled={busy || !changed} onClick={() => void save()} className="rounded-lg bg-crm-blue px-3 py-1.5 text-xs font-bold text-white hover:bg-blue-700 disabled:opacity-50">{busy ? 'Saving' : 'Save notes'}</button>
          </div>
        </div>
      )}
    </section>
  );
}
