/**
 * Feedback of all companies as a chat inbox: the chats on the left (newest first, unread counts), the open chat on the right.
 * Answers go to the person at once; a note stays inside the team. New messages appear by themselves.
 * The address keeps the choices (?status=, ?kind=, ?company=, ?id=, ?search=) so a link opens the same view.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ArrowLeft, Building2, Search } from 'lucide-react';
import { PageHeader } from '../components/platform/PageHeader';
import { useCompanyPanel } from '../components/platform/CompanyPanel';
import { ChatComposer, ChatMessage, ChatThread, Inbox, useLive } from '../components/feedback/Chat';
import { KINDS, Kind, Message, StatusTag, TEAM_STATUS } from '../components/feedback/feedbackParts';
import { control, plainBtn } from '../components/inventory/inventoryUi';
import { serverMessage } from '../utils/billTotals';
import { ROLE_LABELS } from '../config/roles-permissions';
import { platformFeedbackApi } from '../services/api';
import { feedbackChanged } from '../hooks/useFeedbackNews';

interface Row {
  id: string; kind: string; text: string; page: string | null; status: string; userName: string; userRole: string; createdAt: string; lastAt: string;
  waitsForUs: boolean; unread: number; last: { text: string; fromPlatform: boolean; at: string }; tenant: { id: string; name: string; code: string };
}
interface Full {
  id: string; kind: string; text: string; page: string | null; status: string; userName: string; userRole: string; userEmail: string | null; device: string | null; photo: string | null;
  createdAt: string; userReadAt: string | null; tenant: { id: string; name: string; code: string }; messages: (Message & { internal?: boolean })[];
}
interface List { items: Row[]; total: number; pages: number; counts: Record<string, number> }

const TABS = [['new', 'New'], ['working', 'Working'], ['solved', 'Solved'], ['all', 'All']] as const;
const role = (r: string) => ROLE_LABELS[r] || r.replace(/_/g, ' ');
const short = (d: string) => { const x = new Date(d); return x.toDateString() === new Date().toDateString() ? x.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : x.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }); };
const initials = (n: string) => n.split(/\s+/).map((x) => x[0]).join('').slice(0, 2).toUpperCase();

export default function PlatformFeedbackPage() {
  const [params, setParams] = useSearchParams();
  const panel = useCompanyPanel();
  const openId = params.get('id') || '';
  // a link to one chat (from Home, a company or the search) shows it in the list whatever its status
  const status = params.get('status') ?? (openId ? 'all' : 'new');
  const kind = params.get('kind') || '';
  const tenantId = params.get('company') || '';
  const [search, setSearch] = useState(params.get('search') || '');
  const [page, setPage] = useState(1);
  const [list, setList] = useState<List | null>(null);
  const [open, setOpen] = useState<Full | null>(null);
  const [error, setError] = useState('');

  const set = (changes: Record<string, string>) => {
    const next = new URLSearchParams(params);
    Object.entries(changes).forEach(([k, v]) => (v ? next.set(k, v) : next.delete(k)));
    setParams(next, { replace: true });
  };
  const loadList = useCallback(() => {
    platformFeedbackApi.list({ status: status === 'all' ? undefined : status, kind: kind || undefined, tenantId: tenantId || undefined, search: search.trim() || undefined, page })
      .then((r) => { setList(r.data); setError(''); }).catch((e) => setError(serverMessage(e, 'The feedback could not be loaded.')));
  }, [status, kind, tenantId, search, page]);
  const loadChat = useCallback(() => {
    if (!openId) return setOpen(null);
    platformFeedbackApi.read(openId).then((r) => setOpen(r.data)).catch((e) => { setOpen(null); setError(serverMessage(e, 'This chat could not be opened.')); });
  }, [openId]);
  useEffect(() => { const t = setTimeout(loadList, search ? 300 : 0); return () => clearTimeout(t); }, [loadList, search]);
  useEffect(() => setPage(1), [status, kind, tenantId, search]);
  useEffect(loadChat, [loadChat]);
  useLive(loadList, 10000);
  useLive(loadChat, 4000, Boolean(openId));
  useEffect(() => { if (open) setList((l) => l && { ...l, items: l.items.map((x) => (x.id === open.id ? { ...x, unread: 0 } : x)) }); }, [open]);

  const write = async (text: string, note: boolean) => {
    if (!open) return false;
    try { setOpen((await platformFeedbackApi.write(open.id, text, note)).data); loadList(); feedbackChanged(); return true; } catch (e) { setError(serverMessage(e, 'The message could not be sent.')); return false; }
  };
  const move = async (to: string) => {
    if (!open) return;
    try { setOpen((await platformFeedbackApi.setStatus(open.id, to)).data); loadList(); feedbackChanged(); } catch (e) { setError(serverMessage(e, 'The status could not be changed.')); }
  };

  const seen = open?.userReadAt ? new Date(open.userReadAt).getTime() : 0;
  const messages: ChatMessage[] = open ? [
    { id: 'first', mine: false, author: open.userName, text: open.text, at: open.createdAt },
    ...open.messages.map((m) => ({ id: m.id, mine: m.fromPlatform, note: Boolean(m.internal), author: m.authorName, text: m.text, at: m.createdAt, read: m.fromPlatform && !m.internal && seen >= new Date(m.createdAt).getTime() })),
  ] : [];
  const company = tenantId && (list?.items.find((r) => r.tenant.id === tenantId)?.tenant || (open?.tenant.id === tenantId ? open.tenant : null));

  const listPane = (
    <>
      <ul className="min-h-0 flex-1 overflow-y-auto" aria-label="Chats">
        {list === null ? <li className="p-4 text-sm text-slate-600 dark:text-slate-400">Loading</li>
          : list.items.length === 0 ? <li className="p-4 text-sm text-slate-600 dark:text-slate-400">{search || kind || tenantId ? 'Nothing matches.' : status === 'new' ? 'No new feedback. Everything has an answer.' : 'No feedback here.'}</li>
          : list.items.map((r) => (
            <li key={r.id}>
              <button type="button" onClick={() => set({ id: r.id, status })} aria-current={r.id === openId ? 'true' : undefined}
                className={`flex w-full gap-3 border-b border-slate-100 px-3 py-3 text-left dark:border-[#2A3042]/60 ${r.id === openId ? 'bg-crm-blue/10' : 'hover:bg-slate-50 dark:hover:bg-white/5'}`}>
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-crm-blue/15 text-sm font-bold text-crm-blue dark:text-blue-300" aria-hidden="true">{initials(r.userName)}</span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline gap-2"><span className={`truncate text-sm ${r.unread ? 'font-black' : 'font-semibold'} text-slate-900 dark:text-white`}>{r.userName}</span><span className={`ml-auto shrink-0 text-xs ${r.unread ? 'font-bold text-crm-blue' : 'text-slate-500 dark:text-slate-400'}`}>{short(r.last.at)}</span></span>
                  <span className="block truncate text-xs text-slate-500 dark:text-slate-400">{r.tenant.name}</span>
                  <span className={`mt-0.5 block truncate text-sm ${r.unread ? 'font-semibold text-slate-900 dark:text-white' : 'text-slate-600 dark:text-slate-400'}`}>{r.last.fromPlatform ? 'Team: ' : ''}{r.last.text}</span>
                  <span className="mt-1 flex items-center gap-1.5"><Kind kind={r.kind} /><StatusTag status={r.status} words={TEAM_STATUS} />{r.unread > 0 && <span className="ml-auto rounded-full bg-crm-blue px-2 text-xs font-bold leading-5 text-white" aria-label={`${r.unread} new`}>{r.unread}</span>}</span>
                </span>
              </button>
            </li>
          ))}
      </ul>
      {list && list.pages > 1 && (
        <div className="flex items-center justify-between gap-2 border-t border-slate-200 px-3 py-2 text-xs text-slate-700 dark:border-[#2A3042] dark:text-slate-300">
          <button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)} className={plainBtn}>Newer</button>
          <span>{page} of {list.pages}</span>
          <button type="button" disabled={page >= list.pages} onClick={() => setPage(page + 1)} className={plainBtn}>Older</button>
        </div>
      )}
    </>
  );

  const chatPane = !open ? (
    <div className="flex flex-1 items-center justify-center p-6 text-center text-sm text-slate-600 dark:text-slate-400">Choose a chat on the left.</div>
  ) : (
    <>
      <div className="border-b border-slate-200 px-3 py-2.5 dark:border-[#2A3042]">
        <div className="flex items-start gap-2">
          <button type="button" onClick={() => set({ id: '' })} className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/10 md:hidden" aria-label="Back to the chats"><ArrowLeft size={18} /></button>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-bold text-slate-900 dark:text-white">{open.userName} <span className="font-normal text-slate-500 dark:text-slate-400">· {role(open.userRole)}</span></p>
            <p className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-600 dark:text-slate-400">
              <button type="button" onClick={() => panel.open(open.tenant.id)} className="inline-flex items-center gap-1 font-semibold text-crm-blue hover:underline"><Building2 size={12} aria-hidden="true" /> {open.tenant.name}</button>
              {open.userEmail && <span className="break-all">{open.userEmail}</span>}
              {open.page && <span>Page: {open.page}</span>}
              {open.device && <span>{open.device}</span>}
            </p>
          </div>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <Kind kind={open.kind} />
          {(['new', 'working', 'solved'] as const).map((s) => (
            <button key={s} type="button" aria-pressed={open.status === s} onClick={() => void move(s)}
              className={`rounded-full px-3 py-1 text-xs font-bold ${open.status === s ? 'bg-crm-blue text-white' : 'border border-slate-300 text-slate-700 hover:bg-slate-100 dark:border-[#2A3042] dark:text-slate-300 dark:hover:bg-white/5'}`}>{TEAM_STATUS[s]}</button>
          ))}
          <button type="button" onClick={() => set({ company: open.tenant.id, id: '', status: 'all' })} className="ml-auto text-xs font-semibold text-crm-blue hover:underline">All of this company</button>
        </div>
      </div>
      <ChatThread messages={messages} top={open.photo ? <div className="flex justify-start"><img src={open.photo} alt="The picture sent with the feedback" className="max-h-56 w-auto rounded-xl border border-slate-200 dark:border-[#2A3042]" /></div> : undefined} />
      <ChatComposer onSend={write} placeholder={`Answer ${open.userName}`} note />
    </>
  );

  return (
    <div className="space-y-4">
      {/* on a phone an open chat gets the whole screen */}
      <div className={openId ? 'hidden md:block' : ''}><PageHeader title="Feedback" text="Chats with the people who use the CRM. Their company admin does not see them. New messages appear by themselves." /></div>
      <div className={`flex-wrap items-center gap-2 ${openId ? 'hidden md:flex' : 'flex'}`}>
        <nav aria-label="Status" className="flex flex-wrap gap-1 rounded-xl border border-slate-200 bg-white p-1 dark:border-[#2A3042] dark:bg-[#181B26]">
          {TABS.map(([key, label]) => (
            <button key={key} type="button" aria-pressed={status === key || (key === 'all' && status === '')} onClick={() => set({ status: key, id: '' })}
              className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${status === key ? 'bg-crm-blue text-white' : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/5'}`}>
              {label}{key !== 'all' && list ? ` (${list.counts[key] ?? 0})` : ''}
            </button>
          ))}
        </nav>
        <select aria-label="Kind" value={kind} onChange={(e) => set({ kind: e.target.value })} className={control}>
          <option value="">Problems, ideas and questions</option>
          {KINDS.map((k) => <option key={k.key} value={k.key}>{k.label}s only</option>)}
        </select>
        <div className="relative min-w-0 flex-1 basis-56">
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" aria-hidden="true" />
          <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Find words, a person or a company" aria-label="Find" className={`${control} w-full pl-9`} />
        </div>
      </div>
      {tenantId && (
        <p className="flex flex-wrap items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
          Only {company ? `${company.name} (${company.code})` : 'one company'}.
          <button type="button" onClick={() => set({ company: '' })} className="font-semibold text-crm-blue hover:underline">Show all companies</button>
        </p>
      )}
      {error && <p role="alert" className="text-sm font-semibold text-red-700 dark:text-red-400">{error}</p>}
      <Inbox list={listPane} chat={chatPane} showChat={Boolean(openId)} />
    </div>
  );
}
