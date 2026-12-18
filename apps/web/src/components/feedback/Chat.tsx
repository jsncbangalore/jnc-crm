/**
 * The chat between a CRM user and the CRM team, as in a phone's messenger: bubbles, a line for each day,
 * one tick when sent and two blue ticks when the other side has read it, Enter to send (Shift+Enter for a new line).
 * The page asks the server again every few seconds (useLive), so new messages appear by themselves.
 */
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Check, CheckCheck, Send, StickyNote } from 'lucide-react';

export interface ChatMessage { id: string; mine: boolean; author: string; text: string; at: string; read?: boolean; note?: boolean }

const time = (d: string) => new Date(d).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
const dayLabel = (d: string) => {
  const x = new Date(d); const t = new Date(); const y = new Date(Date.now() - 86400000);
  if (x.toDateString() === t.toDateString()) return 'Today';
  if (x.toDateString() === y.toDateString()) return 'Yesterday';
  return x.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
};

/** Runs `load` now and every `ms` while the window is visible, and again when it comes back */
export function useLive(load: () => void, ms: number, on = true) {
  const keep = useRef(load);
  keep.current = load;
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => { if (document.visibilityState === 'visible') keep.current(); }, ms);
    const back = () => document.visibilityState === 'visible' && keep.current();
    document.addEventListener('visibilitychange', back);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', back); };
  }, [ms, on]);
}

export function ChatThread({ messages, top }: { messages: ChatMessage[]; top?: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  const count = useRef(0);
  // stay at the newest message, unless the person scrolled up to read older ones
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    if (atEnd.current || messages.length !== count.current && messages[messages.length - 1]?.mine) el.scrollTop = el.scrollHeight;
    count.current = messages.length;
  }, [messages]);
  let lastDay = '';
  return (
    <div ref={box} onScroll={(e) => { const el = e.currentTarget; atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60; }}
      className="min-h-0 flex-1 space-y-1.5 overflow-y-auto bg-slate-50 px-3 py-4 dark:bg-[#12151F] sm:px-5" role="log" aria-live="polite" aria-label="Messages">
      {top}
      {messages.map((m) => {
        const d = dayLabel(m.at); const line = d !== lastDay; lastDay = d;
        return (
          <React.Fragment key={m.id}>
            {line && <div className="flex justify-center py-2"><span className="rounded-full bg-white px-3 py-0.5 text-xs font-semibold text-slate-600 shadow-sm dark:bg-white/10 dark:text-slate-300">{d}</span></div>}
            <div className={`flex ${m.mine ? 'justify-end' : 'justify-start'}`}>
              <div className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-sm shadow-sm sm:max-w-[70%] ${m.note ? 'border border-dashed border-amber-400 bg-amber-50 text-amber-950 dark:border-amber-500/50 dark:bg-amber-500/10 dark:text-amber-100' : m.mine ? 'rounded-br-md bg-crm-blue text-white' : 'rounded-bl-md bg-white text-slate-900 dark:bg-[#1E2230] dark:text-slate-100'}`}>
                {(!m.mine || m.note) && <p className={`mb-0.5 flex items-center gap-1 text-xs font-bold ${m.note ? '' : 'text-crm-blue dark:text-blue-300'}`}>{m.note && <StickyNote size={12} aria-hidden="true" />}{m.note ? `Note for the team · ${m.author}` : m.author}</p>}
                <p className={`whitespace-pre-wrap break-words ${m.mine && !m.note ? '!text-white' : ''}`}>{m.text}</p>
                <p className={`mt-0.5 flex items-center justify-end gap-1 text-[11px] ${m.mine && !m.note ? 'text-white/80' : 'text-slate-500 dark:text-slate-400'}`}>
                  {time(m.at)}
                  {m.mine && !m.note && (m.read ? <CheckCheck size={14} className="text-sky-200" aria-label="Read" /> : <Check size={14} aria-label="Sent" />)}
                </p>
              </div>
            </div>
          </React.Fragment>
        );
      })}
    </div>
  );
}

/** The box to write in. Enter sends, Shift+Enter makes a new line. `note` shows "only a note for the team". */
export function ChatComposer({ onSend, placeholder, note, disabled }: { onSend: (text: string, asNote: boolean) => Promise<boolean>; placeholder: string; note?: boolean; disabled?: string }) {
  const [text, setText] = useState('');
  const [asNote, setAsNote] = useState(false);
  const [busy, setBusy] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { const el = area.current; if (el) { el.style.height = 'auto'; el.style.height = `${Math.min(el.scrollHeight, 140)}px`; } }, [text]);
  if (disabled) return <p className="border-t border-slate-200 px-4 py-3 text-sm text-slate-600 dark:border-[#2A3042] dark:text-slate-400">{disabled}</p>;
  const send = async () => {
    const t = text.trim();
    if (!t || busy) return;
    setBusy(true);
    if (await onSend(t, asNote)) setText('');
    setBusy(false);
    area.current?.focus();
  };
  return (
    <div className="border-t border-slate-200 bg-white px-3 py-2.5 dark:border-[#2A3042] dark:bg-[#181B26]">
      {note && (
        <label className="mb-1.5 flex w-fit items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300">
          <input type="checkbox" checked={asNote} onChange={(e) => setAsNote(e.target.checked)} className="h-4 w-4 rounded" /> Only a note for the team (the person does not see it)
        </label>
      )}
      <div className="flex items-end gap-2">
        <textarea ref={area} rows={1} value={text} maxLength={4000} aria-label="Message" placeholder={asNote ? 'Note for the team' : placeholder}
          onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send(); } }}
          className={`min-h-[42px] flex-1 resize-none rounded-2xl border px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-crm-blue/30 dark:text-white ${asNote ? 'border-amber-400 bg-amber-50 dark:border-amber-500/50 dark:bg-amber-500/10' : 'border-slate-300 bg-slate-50 dark:border-[#2A3042] dark:bg-[#12151F]'}`} />
        <button type="button" onClick={() => void send()} disabled={busy || !text.trim()} aria-label={asNote ? 'Save the note' : 'Send'}
          className={`flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-full text-white disabled:opacity-40 ${asNote ? 'bg-amber-500 hover:bg-amber-600' : 'bg-crm-blue hover:bg-blue-700'}`}>
          <Send size={18} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

/** Two panes: the chats on the left, the open chat on the right. On a phone one at a time. */
export function Inbox({ list, chat, showChat }: { list: React.ReactNode; chat: React.ReactNode; showChat: boolean }) {
  return (
    <div className="flex h-[calc(100dvh-13.25rem)] min-h-[400px] md:h-[calc(100dvh-13rem)] md:min-h-[460px] overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-[#2A3042] dark:bg-[#181B26]">
      <div className={`${showChat ? 'hidden md:flex' : 'flex'} w-full min-w-0 flex-col border-slate-200 dark:border-[#2A3042] md:w-80 md:shrink-0 md:border-r lg:w-96`}>{list}</div>
      <div className={`${showChat ? 'flex' : 'hidden md:flex'} min-w-0 flex-1 flex-col`}>{chat}</div>
    </div>
  );
}
