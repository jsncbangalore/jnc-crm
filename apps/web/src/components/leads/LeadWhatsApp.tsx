/** The WhatsApp talk with one lead. Free text is possible for 24 hours after the customer wrote; that is a rule of WhatsApp. */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Send } from 'lucide-react';
import { whatsappApi } from '../../services/api';
import { ErrorNote, Loading, control, mainBtn, serverMessage, timeOf } from '../inventory/inventoryUi';

interface Talk {
  connected: boolean;
  stopped: boolean;
  hasPhone: boolean;
  answerUntil: string | null;
  messages: { id: string; direction: 'in' | 'out'; text: string; status: string; error: string | null; createdAt: string; user: { name: string } | null }[];
}
const STATE: Record<string, string> = { sending: 'Sending', sent: 'Sent', delivered: 'Delivered', read: 'Read', unknown: 'Not sure if it arrived' };

export default function LeadWhatsApp({ leadId, canWrite }: { leadId: string; canWrite: boolean }) {
  const [talk, setTalk] = useState<Talk | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const end = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    try {
      setTalk((await whatsappApi.talk(leadId)).data);
    } catch (err) {
      setError(serverMessage(err, 'The messages could not be loaded.'));
    }
  }, [leadId]);
  useEffect(() => {
    void load();
    const timer = setInterval(() => document.visibilityState === 'visible' && void load(), 15_000);
    return () => clearInterval(timer);
  }, [load]);
  const count = talk?.messages.length;
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'nearest' });
  }, [count]);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      setTalk((await whatsappApi.reply(leadId, text)).data);
      setText('');
    } catch (err) {
      setError(serverMessage(err, 'The message was not sent.'));
      void load();
    } finally {
      setBusy(false);
    }
  };

  if (!talk) return error ? <ErrorNote>{error}</ErrorNote> : <Loading label="Loading..." />;
  const why = !talk.connected ? 'WhatsApp is not connected.' : talk.stopped ? 'The customer wrote STOP and gets no more messages.' : !talk.hasPhone ? 'This lead has no mobile number.' : !talk.answerUntil ? 'You can write here for 24 hours after the customer writes to you. Before that, a flow can send an approved text.' : '';
  return (
    <div className="space-y-3 text-sm">
      {!talk.messages.length && <p className="py-6 text-center text-slate-600 dark:text-slate-400">No WhatsApp messages yet.</p>}
      <ul className="space-y-2">
        {talk.messages.map((m) => (
          <li key={m.id} className={`flex ${m.direction === 'out' ? 'justify-end' : ''}`}>
            <div className={`max-w-[85%] rounded-2xl px-3 py-2 ${m.direction === 'out' ? 'rounded-br-md bg-emerald-100 text-emerald-950 dark:bg-emerald-500/20 dark:text-emerald-50' : 'rounded-bl-md bg-slate-100 text-slate-900 dark:bg-white/10 dark:text-slate-100'}`}>
              <p className="whitespace-pre-line break-words">{m.text}</p>
              <p className="mt-1 text-xs opacity-75">{timeOf(m.createdAt)}{m.direction === 'out' ? ` · ${m.user?.name || 'Flow'} · ${m.status === 'failed' ? 'Not sent' : STATE[m.status] || m.status}` : ''}</p>
              {m.error && <p className="mt-1 text-xs font-semibold text-red-700 dark:text-red-300">{m.error}</p>}
            </div>
          </li>
        ))}
      </ul>
      <div ref={end} />
      <ErrorNote>{error}</ErrorNote>
      {why ? (
        <p className="rounded-lg bg-slate-100 px-3 py-2 text-slate-700 dark:bg-white/5 dark:text-slate-300">{why} {!talk.connected && <Link to="/start-setup?tab=whatsapp" className="font-bold text-crm-blue hover:underline">Open WhatsApp settings</Link>}</p>
      ) : canWrite ? (
        <form onSubmit={(e) => void send(e)} className="flex items-end gap-2">
          <textarea aria-label="Message" rows={2} maxLength={4000} value={text} onChange={(e) => setText(e.target.value)} placeholder="Write a message" className={`${control} min-w-0 flex-1`} />
          <button type="submit" disabled={busy || !text.trim()} className={mainBtn}><Send size={14} aria-hidden="true" /> {busy ? 'Sending' : 'Send'}</button>
        </form>
      ) : null}
    </div>
  );
}
