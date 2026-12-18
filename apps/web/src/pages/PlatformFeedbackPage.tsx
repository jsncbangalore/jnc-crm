/**
 * All feedback from all companies, for the platform team. Answers go to the person who wrote it;
 * a note stays inside the team. The address keeps the choices (?status=, ?company=, ?id=) so a link opens the same view.
 */
import { SidePanel } from '../components/platform/SidePanel';
import { PageHeader } from '../components/platform/PageHeader';
import React, { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Building2, MessageSquare, Search, Send } from 'lucide-react';
import { AccessibleModal } from '../components/common/AccessibleModal';
import { KINDS, Kind, Message, StatusTag, TEAM_STATUS, Talk, when } from '../components/feedback/feedbackParts';
import { control, mainBtn, plainBtn } from '../components/inventory/inventoryUi';
import { serverMessage } from '../utils/billTotals';
import { ROLE_LABELS } from '../config/roles-permissions';
import { platformFeedbackApi } from '../services/api';
import { feedbackChanged } from '../hooks/useFeedbackNews';

interface Row {
  id: string; kind: string; text: string; page: string | null; status: string; userName: string; userRole: string;
  createdAt: string; lastAt: string; waitsForUs: boolean; tenant: { id: string; name: string; code: string };
}
interface Full extends Omit<Row, 'waitsForUs'> { userEmail: string | null; device: string | null; photo: string | null; messages: Message[] }
interface List { items: Row[]; total: number; pages: number; counts: Record<string, number> }

const TABS = [['new', 'New'], ['working', 'Working on it'], ['solved', 'Solved'], ['', 'All']] as const;
const role = (r: string) => ROLE_LABELS[r] || r.replace(/_/g, ' ');

export default function PlatformFeedbackPage() {
  const [params, setParams] = useSearchParams();
  const status = params.get('status') ?? 'new';
  const kind = params.get('kind') || '';
  const tenantId = params.get('company') || '';
  const openId = params.get('id') || '';
  const [search, setSearch] = useState(params.get('search') || '');
  const [page, setPage] = useState(1);
  const [list, setList] = useState<List | null>(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<Full | null>(null);
  const [text, setText] = useState('');
  const [note, setNote] = useState(false);
  const [busy, setBusy] = useState(false);
  const [openError, setOpenError] = useState('');

  const set = (changes: Record<string, string>) => {
    const next = new URLSearchParams(params);
    Object.entries(changes).forEach(([k, v]) => (v ? next.set(k, v) : next.delete(k)));
    setParams(next, { replace: true });
  };

  const load = useCallback(() => {
    platformFeedbackApi
      .list({ status: status === 'all' ? undefined : status, kind: kind || undefined, tenantId: tenantId || undefined, search: search.trim() || undefined, page })
      .then((r) => { setList(r.data); setError(''); })
      .catch((e) => setError(serverMessage(e, 'The feedback could not be loaded.')));
  }, [status, kind, tenantId, search, page]);
  useEffect(() => {
    const t = setTimeout(load, search ? 300 : 0);
    return () => clearTimeout(t);
  }, [load, search]);
  useEffect(() => setPage(1), [status, kind, tenantId, search]);

  useEffect(() => {
    if (!openId) return setOpen(null);
    setText(''); setNote(false); setOpenError('');
    platformFeedbackApi.read(openId).then((r) => setOpen(r.data)).catch((e) => { setOpen(null); setError(serverMessage(e, 'This feedback could not be opened.')); });
  }, [openId]);

  /** Closing with a half-written answer asks first */
  const closeOpen = useCallback(() => {
    if (text.trim() && !window.confirm('Close without sending your answer?')) return;
    set({ id: '' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, params]);
  const done = (r: { data: Full }) => { setOpen(r.data); load(); feedbackChanged(); };
  const write = async () => {
    if (!open || !text.trim()) return setOpenError('Write a message.');
    setBusy(true);
    try {
      done(await platformFeedbackApi.write(open.id, text.trim(), note));
      setText(''); setOpenError('');
    } catch (e) {
      setOpenError(serverMessage(e, 'The message could not be saved.'));
    } finally {
      setBusy(false);
    }
  };
  const move = async (to: string) => {
    if (!open) return;
    setBusy(true);
    try {
      done(await platformFeedbackApi.setStatus(open.id, to));
    } catch (e) {
      setOpenError(serverMessage(e, 'The status could not be changed.'));
    } finally {
      setBusy(false);
    }
  };

  const company = tenantId && (list?.items.find((r) => r.tenant.id === tenantId)?.tenant || (open?.tenant.id === tenantId ? open.tenant : null));
  return (
    <div className="space-y-5">
      <PageHeader title="Feedback" text="Problems, ideas and questions from the people who use the CRM. Their company admin does not see them." />

      <div className="flex flex-wrap items-center gap-2">
        <nav aria-label="Status" className="flex flex-wrap gap-1 rounded-xl border border-slate-200 bg-white p-1 dark:border-[#2A3042] dark:bg-[#181B26]">
          {TABS.map(([key, label]) => (
            <button key={key || 'all'} type="button" aria-pressed={status === key || (key === '' && status === 'all')} onClick={() => set({ status: key || 'all' })}
              className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${status === key || (key === '' && status === 'all') ? 'bg-crm-blue text-white' : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/5'}`}>
              {label}{key && list ? ` (${list.counts[key] ?? 0})` : ''}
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

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-[#2A3042] dark:bg-[#141722]">
        <table className="stack-table w-full text-left text-sm">
          <thead className="border-b border-slate-200 bg-slate-50 text-xs text-slate-700 dark:border-[#2A3042] dark:bg-[#181B26] dark:text-slate-300">
            <tr><th className="px-4 py-2.5">Feedback</th><th className="px-4 py-2.5">From</th><th className="px-4 py-2.5">Company</th><th className="px-4 py-2.5">Status</th><th className="px-4 py-2.5">Last</th></tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-slate-900 dark:divide-[#2A3042]/60 dark:text-slate-100">
            {list === null ? (
              <tr><td colSpan={5} className="px-4 py-8 text-center text-slate-600 dark:text-slate-400">Loading</td></tr>
            ) : list.items.length === 0 ? (
              <tr><td colSpan={5} className="px-4 py-8 text-center text-slate-600 dark:text-slate-400">{search || kind || tenantId ? 'Nothing matches.' : status === 'new' ? 'No new feedback. Everything has an answer.' : 'No feedback here.'}</td></tr>
            ) : (
              list.items.map((r) => (
                <tr key={r.id} onClick={() => set({ id: r.id })} className="cursor-pointer hover:bg-slate-50 dark:hover:bg-white/5">
                  <td data-label="Feedback" className="px-4 py-3">
                    <button type="button" onClick={(e) => { e.stopPropagation(); set({ id: r.id }); }} className="flex w-full min-w-0 items-start gap-2 text-left">
                      <Kind kind={r.kind} />
                      <span className="min-w-0 flex-1">
                        <span className="line-clamp-2 break-words">{r.text}</span>
                        {r.waitsForUs && <span className="mt-0.5 block text-xs font-semibold text-rose-700 dark:text-rose-400">Waits for our answer</span>}
                      </span>
                    </button>
                  </td>
                  <td data-label="From" className="px-4 py-3"><span><span className="block font-semibold">{r.userName}</span><span className="block text-xs text-slate-500 dark:text-slate-400">{role(r.userRole)}</span></span></td>
                  <td data-label="Company" className="px-4 py-3"><span><span className="block">{r.tenant.name}</span><span className="block text-xs text-slate-500 dark:text-slate-400">{r.tenant.code}</span></span></td>
                  <td data-label="Status" className="px-4 py-3"><StatusTag status={r.status} words={TEAM_STATUS} /></td>
                  <td data-label="Last" className="whitespace-nowrap px-4 py-3 text-xs text-slate-600 dark:text-slate-400">{when(r.lastAt)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      {list && list.pages > 1 && (
        <div className="flex items-center justify-between gap-2 text-sm text-slate-700 dark:text-slate-300">
          <span>{list.total} in all</span>
          <div className="flex gap-2">
            <button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)} className={plainBtn}>Back</button>
            <span className="self-center">Page {page} of {list.pages}</span>
            <button type="button" disabled={page >= list.pages} onClick={() => setPage(page + 1)} className={plainBtn}>Next</button>
          </div>
        </div>
      )}

      {open && (
        <SidePanel wide onClose={closeOpen} title="Feedback" subtitle={`${open.userName}, ${open.tenant.name}`}>
          <div className="space-y-4 p-4 sm:p-5">
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 rounded-lg bg-slate-100 p-3 text-sm text-slate-900 dark:bg-white/5 dark:text-slate-100">
              <dt className="font-semibold text-slate-600 dark:text-slate-400">From</dt><dd className="min-w-0 break-words">{open.userName}, {role(open.userRole)}{open.userEmail ? `, ${open.userEmail}` : ''}</dd>
              <dt className="font-semibold text-slate-600 dark:text-slate-400">Company</dt>
              <dd className="flex flex-wrap gap-x-3">{open.tenant.name} ({open.tenant.code})
                <Link to={`/platform/companies/${open.tenant.id}`} className="inline-flex items-center gap-1 font-semibold text-crm-blue hover:underline"><Building2 size={13} aria-hidden="true" /> Open the company</Link>
                <button type="button" onClick={() => set({ company: open.tenant.id, id: '', status: 'all' })} className="font-semibold text-crm-blue hover:underline">All its feedback</button>
              </dd>
              {open.page && <><dt className="font-semibold text-slate-600 dark:text-slate-400">Page</dt><dd className="break-all">{open.page}</dd></>}
              {open.device && <><dt className="font-semibold text-slate-600 dark:text-slate-400">Device</dt><dd>{open.device}</dd></>}
              <dt className="font-semibold text-slate-600 dark:text-slate-400">Sent</dt><dd>{when(open.createdAt)}</dd>
            </dl>
            <div className="flex flex-wrap items-center gap-2">
              <Kind kind={open.kind} />
              <span className="text-sm font-semibold text-slate-700 dark:text-slate-300">Status:</span>
              {(['new', 'working', 'solved'] as const).map((s) => (
                <button key={s} type="button" disabled={busy} aria-pressed={open.status === s} onClick={() => void move(s)}
                  className={`rounded-full px-3 py-1 text-xs font-bold ${open.status === s ? 'bg-crm-blue text-white' : 'border border-slate-300 text-slate-700 hover:bg-slate-100 dark:border-[#2A3042] dark:text-slate-300 dark:hover:bg-white/5'}`}>{TEAM_STATUS[s]}</button>
              ))}
            </div>
            {open.photo && <img src={open.photo} alt="The picture sent with the feedback" className="max-h-80 w-auto rounded-lg border border-slate-200 dark:border-[#2A3042]" />}
            <Talk first={{ name: open.userName, text: open.text, at: open.createdAt }} messages={open.messages} mine="platform" />
            <div className="space-y-2 border-t border-slate-200 pt-4 dark:border-[#2A3042]">
              <label htmlFor="pf-text" className="block text-sm font-bold text-slate-900 dark:text-white">{note ? 'Note for the team' : `Answer to ${open.userName}`}</label>
              <textarea id="pf-text" rows={3} maxLength={4000} value={text} onChange={(e) => setText(e.target.value)} className={`${control} w-full`} />
              <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
                <input type="checkbox" checked={note} onChange={(e) => setNote(e.target.checked)} className="h-4 w-4 rounded border-slate-300" />
                Only a note for the team ({open.userName} does not see it)
              </label>
              {openError && <p role="alert" className="text-sm font-semibold text-red-700 dark:text-red-400">{openError}</p>}
              <div className="flex justify-end gap-2">
                <button type="button" onClick={closeOpen} className={plainBtn}>Close</button>
                <button type="button" disabled={busy} onClick={() => void write()} className={mainBtn}><Send size={15} aria-hidden="true" /> {note ? 'Save the note' : 'Send the answer'}</button>
              </div>
            </div>
          </div>
        </SidePanel>
      )}
    </div>
  );
}
