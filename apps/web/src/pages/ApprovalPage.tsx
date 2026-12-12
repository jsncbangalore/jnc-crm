/** The page a customer opens from a link, without login: look at the posts and click Approve or Change. */
import React, { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Check, FileText } from 'lucide-react';
import { publicApprovalApi } from '../services/api';
import { CONTENT_KIND, PrivatePicture } from '../components/projects/ProjectContent';
import { ErrorNote, Field, Loading, control, dayOf, mainBtn, plainBtn, serverMessage } from '../components/inventory/inventoryUi';
import { Pill, box, linkBtn, soft } from '../components/projects/workUi';

interface Item {
  id: string;
  kind: string;
  title: string;
  text: string | null;
  platform: string | null;
  link: string | null;
  day: string | null;
  status: 'approval' | 'approved' | 'change';
  customerNote: string | null;
  answeredBy: string | null;
  files: { id: string; name: string; mimeType: string }[];
}
interface Page {
  company: string;
  project: string;
  items: Item[];
}

const NAME_KEY = 'crm_approval_name';
const savedName = () => {
  try {
    return localStorage.getItem(NAME_KEY) || '';
  } catch {
    return '';
  }
};

export default function ApprovalPage() {
  const { token = '' } = useParams();
  const [page, setPage] = useState<Page | null>(null);
  const [error, setError] = useState('');
  const [name, setName] = useState(savedName);

  const load = useCallback(async () => {
    try {
      setPage((await publicApprovalApi.page(token)).data);
      setError('');
    } catch (err) {
      setError(serverMessage(err, 'This page could not be opened. Check your internet and try again.'));
    }
  }, [token]);
  useEffect(() => void load(), [load]);
  useEffect(() => {
    document.title = page ? `Approve: ${page.project}` : 'Approval';
    // The secret link must not show up in a search engine
    const meta = document.createElement('meta');
    meta.name = 'robots';
    meta.content = 'noindex, nofollow';
    document.head.appendChild(meta);
    return () => meta.remove();
  }, [page]);

  const keepName = (n: string) => {
    setName(n);
    try {
      localStorage.setItem(NAME_KEY, n);
    } catch {
      /* private mode: the name is typed again next time */
    }
  };
  const waiting = page?.items.filter((i) => i.status === 'approval') || [];
  const answered = page?.items.filter((i) => i.status !== 'approval') || [];

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-8 text-slate-900 dark:bg-[#0F121A] dark:text-slate-100">
      <div className="mx-auto max-w-2xl space-y-5">
        {!page && !error && <Loading label="Opening" />}
        {!page && error && <div className="pt-16"><ErrorNote>{error}</ErrorNote></div>}
        {page && (
          <>
            <header>
              <p className={`text-sm ${soft}`}>{page.company}</p>
              <h1 className="mt-1 break-words text-2xl font-black text-slate-950 dark:text-white">{page.project}</h1>
              <p className="mt-2 text-sm">{waiting.length ? `Please look at ${waiting.length === 1 ? 'this one' : `these ${waiting.length}`} and tell us if we can post it.` : 'Thank you. Nothing waits for you now.'}</p>
            </header>
            <ErrorNote>{error}</ErrorNote>
            {waiting.length > 0 && <Field label="Your name"><input autoComplete="name" maxLength={80} value={name} onChange={(e) => keepName(e.target.value)} className={`${control} w-full max-w-xs`} /></Field>}
            {waiting.map((i) => <Post key={i.id} token={token} item={i} name={name} onDone={load} />)}
            {answered.length > 0 && <h2 className="pt-2 text-sm font-bold">Already answered</h2>}
            {answered.map((i) => <Post key={i.id} token={token} item={i} name={name} onDone={load} />)}
          </>
        )}
      </div>
    </main>
  );
}

function Post({ token, item, name, onDone }: { token: string; item: Item; name: string; onDone: () => Promise<void> }) {
  const [change, setChange] = useState(false);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const url = (id: string) => `/api/v1/public-approval/${token}/files/${id}`;

  const answer = async (kind: 'approve' | 'change') => {
    if (!name.trim()) return setError('Enter your name at the top first.');
    if (kind === 'change' && !note.trim()) return setError('Write what should be changed.');
    setBusy(true);
    setError('');
    try {
      await publicApprovalApi.answer(token, item.id, { answer: kind, name: name.trim(), ...(note.trim() ? { note: note.trim() } : {}) });
      await onDone();
    } catch (err) {
      setError(serverMessage(err, 'Your answer could not be saved. Try again.'));
    }
    setBusy(false);
  };
  const openFile = async (id: string) => {
    try {
      const file = await publicApprovalApi.file(token, id);
      const made = URL.createObjectURL(file);
      window.open(made, '_blank', 'noopener');
      setTimeout(() => URL.revokeObjectURL(made), 60000);
    } catch {
      setError('The file could not be opened.');
    }
  };

  return (
    <article className={`${box} space-y-3`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="break-words text-base font-bold">{item.title}</h3>
          <p className={`text-xs ${soft}`}>{[CONTENT_KIND[item.kind]?.[0], item.platform, item.day && dayOf(item.day)].filter(Boolean).join(' · ')}</p>
        </div>
        {item.status === 'approved' && <Pill tone="green">Approved</Pill>}
        {item.status === 'change' && <Pill tone="amber">Change wanted</Pill>}
      </div>
      {item.files.filter((f) => f.mimeType.startsWith('image/')).map((f) => <PrivatePicture key={f.id} url={url(f.id)} name={f.name} className="min-h-32 w-full rounded-lg" />)}
      {item.files.filter((f) => !f.mimeType.startsWith('image/')).map((f) => <button key={f.id} type="button" onClick={() => void openFile(f.id)} className={`flex items-center gap-2 text-sm ${linkBtn}`}><FileText size={15} aria-hidden="true" /> {f.name}</button>)}
      {item.text && <p className="whitespace-pre-wrap break-words text-sm">{item.text}</p>}
      {item.link && <a href={item.link} target="_blank" rel="noreferrer" className={`block break-all text-sm ${linkBtn}`}>Open the design or video</a>}
      {item.status !== 'approval' ? (
        item.customerNote && <p className={`whitespace-pre-wrap break-words text-sm ${soft}`}>{item.answeredBy}: {item.customerNote}</p>
      ) : (
        <div className="space-y-3 border-t border-slate-200 pt-3 dark:border-[#2A3042]">
          <ErrorNote>{error}</ErrorNote>
          {change && <Field label="What should be changed?"><textarea rows={3} autoFocus maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} className={`${control} w-full`} /></Field>}
          <div className="flex flex-wrap gap-2">
            {change ? (
              <>
                <button type="button" disabled={busy} onClick={() => answer('change')} className={mainBtn}>Send change</button>
                <button type="button" disabled={busy} onClick={() => { setChange(false); setNote(''); setError(''); }} className={plainBtn}>Back</button>
              </>
            ) : (
              <>
                <button type="button" disabled={busy} onClick={() => answer('approve')} className={mainBtn}><Check size={15} /> Approve</button>
                <button type="button" disabled={busy} onClick={() => setChange(true)} className={plainBtn}>Change</button>
              </>
            )}
          </div>
        </div>
      )}
    </article>
  );
}
