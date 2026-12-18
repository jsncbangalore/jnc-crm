/**
 * Feedback, a page of the CRM (main menu): send a problem, an idea or a question to the CRM team, and read their answers.
 * Only this person and the CRM team read it; the company admin does not see it. The same page in every company, for every role.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ImagePlus, MessageSquare, Search, Send, X } from 'lucide-react';
import { PageHeader } from '../components/platform/PageHeader';
import { SidePanel } from '../components/platform/SidePanel';
import { KINDS, Kind, Message, StatusTag, Talk, USER_STATUS, when } from '../components/feedback/feedbackParts';
import { mainBtn, plainBtn, control } from '../components/inventory/inventoryUi';
import { serverMessage } from '../utils/billTotals';
import { compressImage } from '../utils/imageCompression';
import { feedbackApi } from '../services/api';
import { useAuth } from '../contexts/AuthContext';
import { BEFORE_SETTINGS_KEY } from '../hooks/useNavModel';
import { feedbackChanged } from '../hooks/useFeedbackNews';

interface Row { id: string; kind: string; text: string; status: string; userUnread: boolean; createdAt: string; lastAt: string }
interface Open { id: string; kind: string; text: string; page: string | null; photo: string | null; status: string; createdAt: string; messages: Message[] }

const box = 'rounded-2xl border border-slate-200 bg-white p-4 dark:border-[#2A3042] dark:bg-[#181B26] sm:p-5';
/** The CRM page the person came from (kept by the page frame; this page itself is left out) */
const lastPage = () => {
  try {
    const p = (sessionStorage.getItem(BEFORE_SETTINGS_KEY) || '').split(/[?#]/)[0];
    return p && p !== '/' && p !== '/feedback' ? p : '';
  } catch {
    return '';
  }
};

export default function FeedbackPage() {
  const { user, isImpersonating } = useAuth();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'yours' ? 'yours' : 'send';
  const [kind, setKind] = useState('');
  const [text, setText] = useState('');
  const [photo, setPhoto] = useState('');
  const [page] = useState(lastPage);
  const [withPage, setWithPage] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [thanks, setThanks] = useState(false);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [listError, setListError] = useState('');
  const [find, setFind] = useState('');
  const [open, setOpen] = useState<Open | null>(null);
  const [answer, setAnswer] = useState('');
  const [answerError, setAnswerError] = useState('');
  const file = useRef<HTMLInputElement>(null);
  const go = (t: 'send' | 'yours') => setParams(t === 'yours' ? { tab: 'yours' } : {}, { replace: true });

  const load = useCallback(() => {
    feedbackApi.mine().then((r) => { setRows(r.data?.items || []); setListError(''); }).catch((e) => setListError(serverMessage(e, 'Your feedback could not be loaded.')));
  }, []);
  useEffect(load, [load]);
  const unread = rows?.filter((r) => r.userUnread).length || 0;

  const pick = async (f?: File) => {
    if (!f) return;
    setError('');
    try {
      setPhoto(await compressImage(f, { maxWidth: 1600, maxHeight: 1600, maxSizeBytes: 450 * 1024, label: 'Picture' }));
    } catch (e: any) {
      setError(e?.message || 'This picture could not be used.');
    }
    if (file.current) file.current.value = '';
  };

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!kind) return setError('Choose what it is: a problem, an idea or a question.');
    if (!text.trim()) return setError('Write your feedback.');
    setSending(true);
    setError('');
    try {
      await feedbackApi.send({ kind, text: text.trim(), ...(withPage && page ? { page } : {}), ...(photo ? { photo } : {}) });
      setKind(''); setText(''); setPhoto(''); setThanks(true);
      load();
      go('yours');
    } catch (err) {
      setError(serverMessage(err, 'Your feedback could not be sent. Please try again.'));
    } finally {
      setSending(false);
    }
  };

  const show = async (id: string) => {
    setAnswer(''); setAnswerError('');
    try {
      const r = await feedbackApi.open(id);
      setOpen(r.data);
      setRows((rs) => rs?.map((x) => (x.id === id ? { ...x, userUnread: false } : x)) || rs);
      feedbackChanged();
    } catch (err) {
      setListError(serverMessage(err, 'This feedback could not be opened.'));
    }
  };

  const reply = async () => {
    if (!open || !answer.trim()) return setAnswerError('Write a message.');
    setSending(true);
    try {
      await feedbackApi.answer(open.id, answer.trim());
      setAnswer(''); setAnswerError('');
      await show(open.id);
      load();
    } catch (err) {
      setAnswerError(serverMessage(err, 'Your message could not be sent.'));
    } finally {
      setSending(false);
    }
  };
  const close = useCallback(() => {
    if (answer.trim() && !window.confirm('Close without sending your message?')) return;
    setOpen(null);
  }, [answer]);

  const shown = (rows || []).filter((r) => !find.trim() || r.text.toLowerCase().includes(find.trim().toLowerCase()));
  const tabBtn = (t: 'send' | 'yours', label: React.ReactNode) => (
    <button type="button" role="tab" aria-selected={tab === t} onClick={() => go(t)}
      className={`inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-semibold ${tab === t ? 'bg-crm-blue text-white' : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/5'}`}>{label}</button>
  );

  return (
    <div className="mx-auto w-full max-w-5xl space-y-5">
      <PageHeader title="Feedback" text="Tell the CRM team about a problem, an idea or a question. Only the CRM team reads it, not your company admin." />
      <div role="tablist" aria-label="Feedback" className="flex w-fit gap-1 rounded-xl border border-slate-200 bg-white p-1 dark:border-[#2A3042] dark:bg-[#181B26]">
        {tabBtn('send', 'Send feedback')}
        {tabBtn('yours', <>Your feedback{rows ? ` (${rows.length})` : ''}{unread > 0 && <span className={`rounded-full px-1.5 text-[11px] font-bold leading-4 ${tab === 'yours' ? 'bg-white text-crm-blue' : 'bg-rose-600 text-white'}`}>{unread} new</span>}</>)}
      </div>

      {tab === 'send' ? (
        isImpersonating ? (
          <p className={`${box} text-sm text-slate-700 dark:text-slate-300`}>You are inside this company as its administrator. Feedback can only be sent by the person themself.</p>
        ) : (
          <form onSubmit={send} className={`${box} space-y-4`} noValidate>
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
              <label htmlFor="fb-text" className="mb-1 block text-sm font-bold text-slate-900 dark:text-white">Your feedback</label>
              <textarea
                id="fb-text" rows={6} maxLength={4000} value={text} onChange={(e) => setText(e.target.value)}
                placeholder={kind === 'problem' ? 'What did you do, and what went wrong?' : kind === 'idea' ? 'What would help you?' : 'Write here'}
                className={`${control} w-full`}
              />
              <p className="mt-1 text-right text-xs text-slate-500 dark:text-slate-400">{text.length} / 4000</p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" id="fb-photo" onChange={(e) => void pick(e.target.files?.[0])} />
              {photo ? (
                <div className="flex items-center gap-3">
                  <img src={photo} alt="The picture you added" className="h-16 w-auto rounded-lg border border-slate-200 dark:border-[#2A3042]" />
                  <button type="button" onClick={() => setPhoto('')} className={plainBtn}><X size={15} aria-hidden="true" /> Remove the picture</button>
                </div>
              ) : (
                <label htmlFor="fb-photo" className={`${plainBtn} cursor-pointer`}><ImagePlus size={16} aria-hidden="true" /> Add a picture</label>
              )}
              {page && (
                <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
                  <input type="checkbox" checked={withPage} onChange={(e) => setWithPage(e.target.checked)} className="h-4 w-4 rounded border-slate-300" />
                  Also send the page I was on ({page})
                </label>
              )}
            </div>
            {error && <p role="alert" className="text-sm font-semibold text-red-700 dark:text-red-400">{error}</p>}
            <div className="flex justify-end">
              <button type="submit" disabled={sending} className={mainBtn}><Send size={15} aria-hidden="true" /> {sending ? 'Sending' : 'Send feedback'}</button>
            </div>
          </form>
        )
      ) : (
        <section aria-labelledby="fb-yours" className={box}>
          {thanks && (
            <p role="status" className="mb-3 flex items-start justify-between gap-3 rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-900 dark:border-emerald-500/40 dark:bg-emerald-500/10 dark:text-emerald-200">
              Thank you. Your feedback was sent. Our answer comes here.
              <button type="button" onClick={() => setThanks(false)} aria-label="Close" className="shrink-0"><X size={16} /></button>
            </p>
          )}
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 id="fb-yours" className="text-base font-bold text-slate-900 dark:text-white">Your feedback</h2>
            <div className="relative">
              <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" aria-hidden="true" />
              <input type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find in your feedback" aria-label="Find in your feedback" className={`${control} w-60 pl-9`} />
            </div>
          </div>
          {listError && <p role="alert" className="mb-2 text-sm font-semibold text-red-700 dark:text-red-400">{listError}</p>}
          {rows === null ? (
            <p className="text-sm text-slate-600 dark:text-slate-400">Loading</p>
          ) : rows.length === 0 ? (
            <div className="py-6 text-center">
              <p className="text-sm text-slate-600 dark:text-slate-400">You have not sent feedback yet.</p>
              <button type="button" onClick={() => go('send')} className={`${mainBtn} mt-3`}><Send size={15} aria-hidden="true" /> Send feedback</button>
            </div>
          ) : shown.length === 0 ? (
            <p className="text-sm text-slate-600 dark:text-slate-400">Nothing matches.</p>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-[#2A3042]">
              {shown.map((r) => (
                <li key={r.id}>
                  <button type="button" onClick={() => void show(r.id)} className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 py-3 text-left hover:bg-slate-50 dark:hover:bg-white/5 sm:px-2">
                    <Kind kind={r.kind} />
                    <span className="min-w-0 flex-1 basis-48 truncate text-sm text-slate-900 dark:text-slate-100">{r.text}</span>
                    {r.userUnread && <span className="inline-flex items-center gap-1 rounded-full bg-crm-blue px-2 py-0.5 text-xs font-bold text-white"><MessageSquare size={12} aria-hidden="true" /> New answer</span>}
                    <StatusTag status={r.status} words={USER_STATUS} />
                    <span className="text-xs text-slate-500 dark:text-slate-400">{when(r.lastAt)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {open && (
        <SidePanel wide onClose={close} title="Your feedback" subtitle={`${USER_STATUS[open.status] || open.status} · sent ${when(open.createdAt)}`}>
          <div className="space-y-4 p-4 sm:p-5">
            <div className="flex flex-wrap gap-2"><Kind kind={open.kind} />{open.page && <span className="text-xs text-slate-600 dark:text-slate-400">Page: {open.page}</span>}</div>
            {open.photo && <img src={open.photo} alt="The picture you sent" className="max-h-72 w-auto rounded-lg border border-slate-200 dark:border-[#2A3042]" />}
            <Talk first={{ name: user?.name || 'You', text: open.text, at: open.createdAt }} messages={open.messages} mine="user" />
            {!isImpersonating && (
              <div className="space-y-2 border-t border-slate-200 pt-4 dark:border-[#2A3042]">
                <label htmlFor="fb-answer" className="block text-sm font-bold text-slate-900 dark:text-white">{open.status === 'solved' ? 'Not solved for you? Write to us' : 'Write to us'}</label>
                <textarea id="fb-answer" rows={3} maxLength={4000} value={answer} onChange={(e) => setAnswer(e.target.value)} className={`${control} w-full`} />
                {answerError && <p role="alert" className="text-sm font-semibold text-red-700 dark:text-red-400">{answerError}</p>}
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={close} className={plainBtn}>Close</button>
                  <button type="button" disabled={sending} onClick={() => void reply()} className={mainBtn}><Send size={15} aria-hidden="true" /> Send</button>
                </div>
              </div>
            )}
          </div>
        </SidePanel>
      )}
    </div>
  );
}
