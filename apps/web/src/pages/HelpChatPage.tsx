/**
 * Settings > Help > Chat with the CRM team. Like a phone's messenger: the chats on the left, the open chat on the right.
 * A new chat is a problem, an idea or a question (with a picture and the page you were on, if wanted).
 * Only this person and the CRM team read it; the company admin does not. New answers appear by themselves.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, CalendarClock, ImagePlus, MessageSquarePlus, Search, Send, X } from 'lucide-react';
import HelpHeader from '../components/feedback/HelpHeader';
import { ChatComposer, ChatMessage, ChatThread, Inbox, useLive } from '../components/feedback/Chat';
import { KINDS, Kind, Message, StatusTag, USER_STATUS } from '../components/feedback/feedbackParts';
import { control, mainBtn, plainBtn } from '../components/inventory/inventoryUi';
import { serverMessage } from '../utils/billTotals';
import { compressImage } from '../utils/imageCompression';
import { feedbackApi } from '../services/api';
import { useAuth } from '../contexts/AuthContext';
import { BEFORE_SETTINGS_KEY } from '../hooks/useNavModel';
import { feedbackChanged } from '../hooks/useFeedbackNews';

interface Row { id: string; kind: string; text: string; status: string; userUnread: boolean; urgent?: boolean; createdAt: string; lastAt: string; last: { text: string; fromPlatform: boolean; at: string } }
interface Open { id: string; kind: string; text: string; page: string | null; photo: string | null; status: string; createdAt: string; teamReadAt: string | null; leavesAt: string | null; messages: Message[] }

const short = (d: string) => { const x = new Date(d); return x.toDateString() === new Date().toDateString() ? x.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : x.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }); };
const lastPage = () => { try { const p = (sessionStorage.getItem(BEFORE_SETTINGS_KEY) || '').split(/[?#]/)[0]; return p && p !== '/' ? p : ''; } catch { return ''; } };

export default function HelpChatPage() {
  const { user, isImpersonating } = useAuth();
  const [params, setParams] = useSearchParams();
  const openId = params.get('id') || '';
  const isNew = params.get('new') === '1';
  const [rows, setRows] = useState<Row[] | null>(null);
  const [open, setOpen] = useState<Open | null>(null);
  const [find, setFind] = useState('');
  const [error, setError] = useState('');
  const go = (p: Record<string, string>) => setParams(p, { replace: !p.id && !p.new });

  const loadList = useCallback(() => {
    feedbackApi.mine().then((r) => { setRows(r.data?.items || []); setError(''); }).catch((e) => setError(serverMessage(e, 'Your chats could not be loaded.')));
  }, []);
  const loadChat = useCallback(() => {
    if (!openId) return setOpen(null);
    feedbackApi.open(openId).then((r) => { setOpen(r.data); feedbackChanged(); }).catch((e) => setError(serverMessage(e, 'This chat could not be opened.')));
  }, [openId]);
  useEffect(loadList, [loadList]);
  useEffect(loadChat, [loadChat]);
  useLive(loadList, 10000);
  useLive(loadChat, 4000, Boolean(openId));
  useEffect(() => { if (openId) setRows((rs) => rs?.map((x) => (x.id === openId ? { ...x, userUnread: false } : x)) || rs); }, [openId, open]);

  const answer = async (text: string) => {
    try { await feedbackApi.answer(openId, text); loadChat(); loadList(); return true; } catch (e) { setError(serverMessage(e, 'Your message could not be sent.')); return false; }
  };

  const read = open?.teamReadAt ? new Date(open.teamReadAt).getTime() : 0;
  const messages: ChatMessage[] = open ? [
    { id: 'first', mine: true, author: user?.name || 'You', text: open.text, at: open.createdAt, read: read >= new Date(open.createdAt).getTime() },
    ...open.messages.map((m) => ({ id: m.id, mine: !m.fromPlatform, author: m.fromPlatform ? 'CRM team' : m.authorName, text: m.text, at: m.createdAt, read: !m.fromPlatform && read >= new Date(m.createdAt).getTime() })),
  ] : [];
  const shown = (rows || []).filter((r) => !find.trim() || `${r.text} ${r.last.text}`.toLowerCase().includes(find.trim().toLowerCase()));

  const list = (
    <>
      <div className="space-y-2 border-b border-slate-200 p-3 dark:border-[#2A3042]">
        {!isImpersonating && <button type="button" onClick={() => go({ new: '1' })} className={`${mainBtn} w-full`}><MessageSquarePlus size={16} aria-hidden="true" /> New chat</button>}
        <div className="relative">
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" aria-hidden="true" />
          <input type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find in your chats" aria-label="Find in your chats" className={`${control} w-full pl-9`} />
        </div>
      </div>
      <ul className="min-h-0 flex-1 overflow-y-auto" aria-label="Your chats">
        {rows === null ? <li className="p-4 text-sm text-slate-600 dark:text-slate-400">Loading</li>
          : shown.length === 0 ? <li className="p-4 text-sm text-slate-600 dark:text-slate-400">{rows.length ? 'Nothing matches.' : 'No chats yet. Start one with "New chat".'}</li>
          : shown.map((r) => (
            <li key={r.id}>
              <button type="button" onClick={() => go({ id: r.id })} aria-current={r.id === openId ? 'true' : undefined}
                className={`flex w-full gap-3 border-b border-slate-100 px-3 py-3 text-left dark:border-[#2A3042]/60 ${r.id === openId ? 'bg-crm-blue/10' : 'hover:bg-slate-50 dark:hover:bg-white/5'}`}>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2"><Kind kind={r.kind} /><span className="ml-auto shrink-0 text-xs text-slate-500 dark:text-slate-400">{short(r.last.at)}</span></span>
                  <span className={`mt-1 block truncate text-sm ${r.userUnread ? 'font-bold text-slate-900 dark:text-white' : 'text-slate-700 dark:text-slate-300'}`}>{r.last.fromPlatform ? 'CRM team: ' : 'You: '}{r.last.text}</span>
                  <span className="mt-1 flex items-center gap-2"><StatusTag status={r.status} words={USER_STATUS} />{r.urgent && r.status !== 'solved' && <span className="rounded-full bg-rose-100 px-2 text-xs font-bold leading-5 text-rose-800 dark:bg-rose-500/15 dark:text-rose-300">Urgent</span>}{r.userUnread && <span className="ml-auto rounded-full bg-crm-blue px-2 text-xs font-bold leading-5 text-white">New</span>}</span>
                </span>
              </button>
            </li>
          ))}
      </ul>
    </>
  );

  const chat = isNew ? <NewChat onCancel={() => go({})} onSent={(id) => { loadList(); go({ id }); }} />
    : !open ? (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center text-sm text-slate-600 dark:text-slate-400">
        <MessageSquarePlus size={36} className="text-slate-300 dark:text-slate-600" aria-hidden="true" />
        <p>Choose a chat on the left, or start a new one.</p>
      </div>
    ) : (
      <>
        <div className="flex items-center gap-2 border-b border-slate-200 px-3 py-2.5 dark:border-[#2A3042]">
          <button type="button" onClick={() => go({})} className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/10 md:hidden" aria-label="Back to your chats"><ArrowLeft size={18} /></button>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-bold text-slate-900 dark:text-white">CRM team</p>
            <p className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-400"><Kind kind={open.kind} /><StatusTag status={open.status} words={USER_STATUS} />{open.page && <span>Page: {open.page}</span>}</p>
          </div>
          {!isImpersonating && open.status !== 'solved' && <Link to={`/support/book?chat=${open.id}&problem=${encodeURIComponent(open.text.slice(0, 900))}`} className="inline-flex shrink-0 items-center gap-1 rounded-full border border-crm-blue px-3 py-1 text-xs font-bold text-crm-blue hover:bg-crm-blue/10"><CalendarClock size={13} aria-hidden="true" /> Book a time</Link>}
        </div>
        <ChatThread messages={messages} top={open.photo ? <div className="flex justify-end"><img src={open.photo} alt="The picture you sent" className="max-h-56 w-auto rounded-xl border border-slate-200 dark:border-[#2A3042]" /></div> : undefined} />
        {open.status === 'solved' ? (
          <div className="flex flex-wrap items-center gap-3 border-t border-slate-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900 dark:border-[#2A3042] dark:bg-emerald-500/10 dark:text-emerald-200">
            <p className="min-w-0 flex-1"><b>This chat is solved and closed.</b>{open.leavesAt && <> It leaves your list on {new Date(open.leavesAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })}.</>} Need more help? Start a new chat.</p>
            {!isImpersonating && <button type="button" onClick={() => go({ new: '1' })} className="inline-flex items-center gap-1.5 rounded-lg bg-crm-blue px-3 py-1.5 text-xs font-bold text-white hover:bg-blue-700"><MessageSquarePlus size={14} aria-hidden="true" /> New chat</button>}
          </div>
        ) : <ChatComposer onSend={(t) => answer(t)} placeholder="Write a message" disabled={isImpersonating ? 'You are inside this company as the CRM team: only the person themself can write here.' : undefined} />}
      </>
    );

  return (
    <div className="space-y-4">
      {/* on a phone an open chat gets the whole screen */}
      <div className={openId || isNew ? 'hidden md:block' : ''}><HelpHeader title="Chat with the CRM team" text="Problems, ideas and questions. Only the CRM team reads them, not your company admin. Answers appear here by themselves." /></div>
      {error && <p role="alert" className="text-sm font-semibold text-red-700 dark:text-red-400">{error}</p>}
      <Inbox list={list} chat={chat} showChat={Boolean(openId) || isNew} />
    </div>
  );
}

/** Start a chat: what it is, the words, a picture and the page the person came from */
function NewChat({ onCancel, onSent }: { onCancel: () => void; onSent: (id: string) => void }) {
  const [kind, setKind] = useState('');
  const [text, setText] = useState('');
  const [photo, setPhoto] = useState('');
  const [page] = useState(lastPage);
  const [withPage, setWithPage] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const file = useRef<HTMLInputElement>(null);
  const pick = async (f?: File) => {
    if (!f) return;
    try { setPhoto(await compressImage(f, { maxWidth: 1600, maxHeight: 1600, maxSizeBytes: 450 * 1024, label: 'Picture' })); setError(''); } catch (e: any) { setError(e?.message || 'This picture could not be used.'); }
    if (file.current) file.current.value = '';
  };
  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!kind) return setError('Choose what it is: a problem, an idea or a question.');
    if (!text.trim()) return setError('Write your message.');
    setBusy(true); setError('');
    try {
      const { data } = await feedbackApi.send({ kind, text: text.trim(), ...(withPage && page ? { page } : {}), ...(photo ? { photo } : {}) });
      onSent(data.id);
    } catch (err) { setError(serverMessage(err, 'Your message could not be sent. Please try again.')); } finally { setBusy(false); }
  };
  return (
    <form onSubmit={send} noValidate className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <div className="flex items-center gap-2 border-b border-slate-200 px-3 py-2.5 dark:border-[#2A3042]">
        <button type="button" onClick={onCancel} className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/10 md:hidden" aria-label="Back to your chats"><ArrowLeft size={18} /></button>
        <p className="text-sm font-bold text-slate-900 dark:text-white">New chat</p>
      </div>
      <div className="space-y-4 p-4">
        <fieldset>
          <legend className="mb-2 text-sm font-bold text-slate-900 dark:text-white">What is it?</legend>
          <div className="grid grid-cols-3 gap-2">
            {KINDS.map((k) => (
              <label key={k.key} className={`flex min-h-[48px] cursor-pointer items-center justify-center gap-2 rounded-xl border px-2 text-sm font-semibold ${kind === k.key ? 'border-crm-blue bg-crm-blue/10 text-crm-blue dark:text-white' : 'border-slate-300 text-slate-800 hover:bg-slate-50 dark:border-[#2A3042] dark:text-slate-200 dark:hover:bg-white/5'}`}>
                <input type="radio" name="kind" value={k.key} checked={kind === k.key} onChange={() => setKind(k.key)} className="sr-only" />
                <k.icon size={16} aria-hidden="true" /> {k.label}
              </label>
            ))}
          </div>
        </fieldset>
        <div>
          <label htmlFor="fb-text" className="mb-1 block text-sm font-bold text-slate-900 dark:text-white">Your message</label>
          <textarea id="fb-text" rows={5} maxLength={4000} value={text} onChange={(e) => setText(e.target.value)} placeholder={kind === 'problem' ? 'What did you do, and what went wrong?' : kind === 'idea' ? 'What would help you?' : 'Write here'} className={`${control} w-full`} />
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" id="fb-photo" onChange={(e) => void pick(e.target.files?.[0])} />
          {photo ? (
            <div className="flex items-center gap-3"><img src={photo} alt="The picture you added" className="h-16 w-auto rounded-lg border border-slate-200 dark:border-[#2A3042]" /><button type="button" onClick={() => setPhoto('')} className={plainBtn}><X size={15} aria-hidden="true" /> Remove the picture</button></div>
          ) : <label htmlFor="fb-photo" className={`${plainBtn} cursor-pointer`}><ImagePlus size={16} aria-hidden="true" /> Add a picture</label>}
          {page && <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300"><input type="checkbox" checked={withPage} onChange={(e) => setWithPage(e.target.checked)} className="h-4 w-4 rounded border-slate-300" /> Also send the page I was on ({page})</label>}
        </div>
        {error && <p role="alert" className="text-sm font-semibold text-red-700 dark:text-red-400">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onCancel} className={plainBtn}>Cancel</button>
          <button type="submit" disabled={busy} className={mainBtn}><Send size={15} aria-hidden="true" /> {busy ? 'Sending' : 'Start the chat'}</button>
        </div>
      </div>
    </form>
  );
}
