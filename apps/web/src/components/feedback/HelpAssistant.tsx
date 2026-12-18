/**
 * The top of Settings > Help: ask the helper first. It answers from the quick answers (utils/helpSearch).
 * Not solved? Talk to a person: a chat with the CRM team (what was asked here goes with it, and it can be urgent),
 * or book a time for a call or a video meeting.
 */
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { CalendarClock, ChevronRight, MessageSquare, Search, Send, Settings, ThumbsUp, UserRound } from 'lucide-react';
import { HelpAnswer } from '../../config/helpContent';
import { findAnswers, findPages } from '../../utils/helpSearch';
import { useSettingsMenu } from '../../hooks/useSettingsMenu';
import { bookingsApi, feedbackApi } from '../../services/api';
import { serverMessage } from '../../utils/billTotals';
import { feedbackChanged } from '../../hooks/useFeedbackNews';
import { KINDS } from './feedbackParts';
import { nextText, TeamStatus, useStartTour } from './HelpHeader';

type Turn = { who: 'you'; text: string } | { who: 'helper'; answers: HelpAnswer[]; pages: { key: string; label: string; to: string }[]; question: string; done?: 'solved' | 'person' } | { who: 'helper-text'; text: string };
export type { TeamStatus } from './HelpHeader';
export { TeamStatusTag } from './HelpHeader';

const POPULAR = ['How do I change invoice numbers?', 'I forgot my password', 'How do I add a person?', 'How do I put my logo on papers?'];

export default function HelpAssistant({ status, impersonating }: { status: TeamStatus | null; impersonating: boolean }) {
  // lives inside the blue Help header: the question box first, the talk with the helper in a white card
  const { groups } = useSettingsMenu();
  const navigate = useNavigate();
  const startTour = useStartTour();
  const [turns, setTurns] = useState<Turn[]>([]);
  const [text, setText] = useState('');
  const [open, setOpen] = useState('');
  const [person, setPerson] = useState(false);
  const log = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { if (log.current) log.current.scrollTop = log.current.scrollHeight; }, [turns, person]);

  const asked = turns.filter((t): t is { who: 'you'; text: string } => t.who === 'you').map((t) => t.text);
  const shown = [...new Set(turns.flatMap((t) => (t.who === 'helper' ? t.answers.map((a) => a.key) : [])))];

  const ask = (e?: React.FormEvent, typed?: string) => {
    e?.preventDefault();
    const q = (typed ?? text).trim();
    if (!q) return;
    const answers = findAnswers(q);
    const pages = findPages(groups.flatMap((g) => g.links), q).map((l) => ({ key: l.key, label: l.label, to: l.to }));
    setTurns((t) => [...t.map((x) => (x.who === 'helper' && !x.done ? { ...x, done: 'person' as const } : x)), { who: 'you', text: q }, { who: 'helper', answers, pages, question: q }]);
    setOpen(answers.length === 1 ? answers[0].key : '');
    setText('');
    setPerson(false);
  };
  const solved = (i: number) => setTurns((t) => [...t.map((x, j) => (j === i && x.who === 'helper' ? { ...x, done: 'solved' as const } : x)), { who: 'helper-text', text: 'Good, glad it helped. Ask again any time.' }]);
  const needPerson = (i: number) => { setTurns((t) => t.map((x, j) => (j === i && x.who === 'helper' ? { ...x, done: 'person' as const } : x))); setPerson(true); };

  return (
    <section aria-label="What do you need help with?">
      {turns.length > 0 && (
        <div className="overflow-hidden rounded-2xl bg-white text-slate-900 shadow-xl dark:bg-[#181B26] dark:text-white">
        <div ref={log} className="max-h-[480px] space-y-3 overflow-y-auto bg-slate-50 px-4 py-4 dark:bg-[#12151F]" role="log" aria-label="Helper">
          {turns.map((t, i) => t.who === 'you' ? (
            <div key={i} className="flex justify-end"><p className="max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-br-md bg-crm-blue px-3.5 py-2 text-sm text-white">{t.text}</p></div>
          ) : t.who === 'helper-text' ? (
            <div key={i} className="flex"><p className="max-w-[85%] rounded-2xl rounded-bl-md bg-white px-3.5 py-2 text-sm text-slate-800 shadow-sm dark:bg-[#1E2230] dark:text-slate-100">{t.text}</p></div>
          ) : (
            <div key={i} className="flex">
              <div className="w-full max-w-[92%] rounded-2xl rounded-bl-md bg-white px-3.5 py-3 text-sm text-slate-800 shadow-sm dark:bg-[#1E2230] dark:text-slate-100">
                <p className="mb-2 text-xs font-bold text-crm-blue dark:text-blue-300">Helper</p>
                {t.answers.length ? (
                  <>
                    <p>{t.answers.length === 1 ? 'This should help:' : 'One of these should help:'}</p>
                    <ul className="mt-2 space-y-1.5">
                      {t.answers.map((a) => (
                        <li key={a.key} className="rounded-xl border border-slate-200 dark:border-[#2A3042]">
                          <button type="button" aria-expanded={open === a.key} onClick={() => setOpen(open === a.key ? '' : a.key)} className="flex w-full items-center gap-2 px-3 py-2 text-left font-semibold hover:text-crm-blue">
                            <span className="flex-1">{a.q}</span><ChevronRight size={15} className={`shrink-0 text-slate-400 transition-transform ${open === a.key ? 'rotate-90' : ''}`} aria-hidden="true" />
                          </button>
                          {open === a.key && (
                            <div className="px-3 pb-3 text-slate-700 dark:text-slate-300">
                              <p>{a.a}</p>
                              {a.key === 'tour' && <button type="button" onClick={startTour} className="mt-2 font-bold text-crm-blue hover:underline">Show me around</button>}
                              {a.link && <Link to={a.link.to} className="mt-2 inline-flex items-center gap-1 font-bold text-crm-blue hover:underline">{a.link.label} <ChevronRight size={14} aria-hidden="true" /></Link>}
                            </div>
                          )}
                        </li>
                      ))}
                    </ul>
                  </>
                ) : <p>I did not find an answer to that. The CRM team can help you.</p>}
                {t.pages.length > 0 && (
                  <p className="mt-2 flex flex-wrap items-center gap-1.5 text-xs"><span className="font-semibold text-slate-500">Settings:</span>{t.pages.map((p) => <Link key={p.key} to={p.to} className="inline-flex items-center gap-1 rounded-full border border-slate-300 px-2.5 py-0.5 font-semibold hover:border-crm-blue hover:text-crm-blue dark:border-[#2A3042]"><Settings size={12} aria-hidden="true" /> {p.label}</Link>)}</p>
                )}
                {!t.done && (
                  <div className="mt-3 flex flex-wrap gap-2 border-t border-slate-100 pt-3 dark:border-[#2A3042]">
                    {t.answers.length > 0 && <button type="button" onClick={() => solved(i)} className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300 px-3 py-1 text-xs font-bold text-emerald-800 hover:bg-emerald-50 dark:border-emerald-500/40 dark:text-emerald-300 dark:hover:bg-emerald-500/10"><ThumbsUp size={13} aria-hidden="true" /> Yes, that solved it</button>}
                    <button type="button" onClick={() => needPerson(i)} className="inline-flex items-center gap-1.5 rounded-full bg-crm-blue px-3 py-1 text-xs font-bold text-white hover:bg-blue-700"><UserRound size={13} aria-hidden="true" /> {t.answers.length ? 'No, I need a person' : 'Talk to the CRM team'}</button>
                  </div>
                )}
              </div>
            </div>
          ))}
          {person && (impersonating
            ? <p className="text-sm text-slate-600 dark:text-slate-400">You are inside this company as the CRM team: only the person themself can write or book.</p>
            : <TalkToPerson asked={asked} shown={shown} status={status} onChat={(id) => navigate(`/support/chat?id=${id}`)} onBook={() => navigate(`/support/book?problem=${encodeURIComponent((asked[asked.length - 1] || '').slice(0, 900))}`)} />)}
        </div>
        <form onSubmit={ask} className="flex items-end gap-2 border-t border-slate-200 px-3 py-3 dark:border-[#2A3042]">
          <input value={text} onChange={(e) => setText(e.target.value)} maxLength={300} aria-label="Ask the helper" placeholder="Ask something else"
            className="h-11 min-w-0 flex-1 rounded-full border border-slate-300 bg-slate-50 px-4 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-crm-blue/30 dark:border-[#2A3042] dark:bg-[#12151F] dark:text-white" />
          <button type="submit" disabled={!text.trim()} aria-label="Ask" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-crm-blue text-white hover:bg-blue-700 disabled:opacity-40"><Send size={17} aria-hidden="true" /></button>
        </form>
        </div>
      )}
      {turns.length === 0 && (
        <>
          <form onSubmit={ask} className="flex items-center gap-2 rounded-2xl bg-white p-1.5 shadow-xl shadow-blue-950/20 dark:bg-[#181B26]">
            <Search size={20} className="ml-3 shrink-0 text-slate-400" aria-hidden="true" />
            <input value={text} onChange={(e) => setText(e.target.value)} maxLength={300} aria-label="Ask the helper" placeholder="Ask a question, for example: how do I change invoice numbers?"
              className="h-11 min-w-0 flex-1 bg-transparent px-1 text-[15px] text-slate-900 placeholder:text-slate-400 focus:outline-none dark:text-white" />
            <button type="submit" disabled={!text.trim()} className="inline-flex h-11 shrink-0 items-center gap-2 rounded-xl bg-slate-900 px-4 text-sm font-bold text-white hover:bg-slate-800 disabled:opacity-40 dark:bg-crm-blue"><Send size={15} aria-hidden="true" /><span className="hidden sm:inline">Ask</span></button>
          </form>
          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
            <span className="font-semibold text-blue-100">Popular:</span>
            {POPULAR.map((q) => <button key={q} type="button" onClick={() => ask(undefined, q)} className="rounded-full bg-white/15 px-3 py-1 font-semibold text-white ring-1 ring-white/20 hover:bg-white/25">{q}</button>)}
          </div>
          {!impersonating && (
            <p className="mt-3 text-xs text-blue-100">
              Or straight to a person: <Link to="/support/chat?new=1" className="font-bold text-white underline-offset-2 hover:underline">chat with the CRM team</Link> · <Link to="/support/book" className="font-bold text-white underline-offset-2 hover:underline">book a time</Link>
            </p>
          )}
        </>
      )}
    </section>
  );
}

/** The two ways to a person, after the helper could not help */
function TalkToPerson({ asked, shown, status, onChat, onBook }: { asked: string[]; shown: string[]; status: TeamStatus | null; onChat: (id: string) => void; onBook: () => void }) {
  const [kind, setKind] = useState('problem');
  const last = asked[asked.length - 1] || '';
  const [text, setText] = useState(last); // the question that was not solved; all of them go along as a note
  const [urgent, setUrgent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => setText(last), [last]);
  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return setError('Write what you need.');
    setBusy(true); setError('');
    try {
      const { data } = await feedbackApi.send({ kind, text: text.trim(), urgent: kind === 'problem' && urgent, helperAsked: asked.slice(-10).map((q) => q.slice(0, 300)), helperShown: shown.slice(0, 30) });
      feedbackChanged();
      onChat(data.id);
    } catch (err) { setError(serverMessage(err, 'Your message could not be sent. Please try again.')); setBusy(false); }
  };
  return (
    <div className="grid gap-3 md:grid-cols-2">
      <form onSubmit={send} className="space-y-3 rounded-2xl border border-crm-blue/30 bg-white p-4 dark:bg-[#1E2230]" aria-label="Chat with the CRM team">
        <p className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white"><MessageSquare size={16} className="text-crm-blue" aria-hidden="true" /> Chat with the CRM team</p>
        <p className="text-xs text-slate-600 dark:text-slate-400">{status?.open ? 'They are at work now and answer here as soon as they can.' : `They answer when they are back${status?.next ? ` (${nextText(status)})` : ''}.`} What you asked the helper goes with it.</p>
        <div className="flex gap-1.5" role="radiogroup" aria-label="What is it?">
          {KINDS.map((k) => (
            <button key={k.key} type="button" role="radio" aria-checked={kind === k.key} onClick={() => setKind(k.key)}
              className={`flex-1 rounded-lg border px-2 py-1.5 text-xs font-bold ${kind === k.key ? 'border-crm-blue bg-crm-blue/10 text-crm-blue dark:text-white' : 'border-slate-300 text-slate-700 dark:border-[#2A3042] dark:text-slate-300'}`}>{k.label}</button>
          ))}
        </div>
        <textarea rows={3} maxLength={4000} value={text} onChange={(e) => setText(e.target.value)} aria-label="Your message" className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm dark:border-[#2A3042] dark:bg-[#12151F] dark:text-white" />
        {kind === 'problem' && (
          <label className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-900 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-200">
            <input type="checkbox" checked={urgent} onChange={(e) => setUrgent(e.target.checked)} className="mt-0.5 h-4 w-4" />
            <span><b>Urgent: my work has stopped.</b> The CRM team sees it first.</span>
          </label>
        )}
        {error && <p role="alert" className="text-sm font-semibold text-red-700 dark:text-red-400">{error}</p>}
        <button type="submit" disabled={busy} className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-crm-blue px-4 py-2.5 text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-60"><Send size={15} aria-hidden="true" /> {busy ? 'Sending' : 'Send to the CRM team'}</button>
      </form>
      <div className="flex flex-col rounded-2xl border border-slate-200 bg-white p-4 dark:border-[#2A3042] dark:bg-[#1E2230]">
        <p className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white"><CalendarClock size={16} className="text-crm-blue" aria-hidden="true" /> Book a time</p>
        <p className="mt-1 flex-1 text-xs text-slate-600 dark:text-slate-400">Choose a free time and the CRM team calls you, or meets you in a video meeting, and solves it with you. {status?.text}</p>
        <button type="button" onClick={onBook} className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-crm-blue px-4 py-2.5 text-sm font-bold text-crm-blue hover:bg-crm-blue/10"><CalendarClock size={15} aria-hidden="true" /> Choose a time</button>
      </div>
    </div>
  );
}
