/**
 * One company in a side window: open it from any platform page with useCompanyPanel().open(id).
 * Shows who they are and whether they use the CRM, lets the person write a note, and links to the full page.
 */
import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ExternalLink, LogIn, Mail, Phone, Timer } from 'lucide-react';
import { SidePanel } from './SidePanel';
import { AccessNote, TrialTag, TrialWindow, accessOpen, ago, day } from './platformParts';
import { control, mainBtn, plainBtn } from '../inventory/inventoryUi';
import { serverMessage } from '../../utils/billTotals';
import { overviewApi, signupsApi } from '../../services/api';
import { useAllowedPages } from '../../hooks/useAllowedPages';

const Ctx = createContext<{ open: (id: string) => void }>({ open: () => undefined });
export const useCompanyPanel = () => useContext(Ctx);

export function CompanyPanelProvider({ children }: { children: React.ReactNode }) {
  const [id, setId] = useState<string | null>(null);
  const close = useCallback(() => setId(null), []);
  return (
    <Ctx.Provider value={{ open: setId }}>
      {children}
      {id && <CompanyPanel id={id} onClose={close} />}
    </Ctx.Provider>
  );
}

function CompanyPanel({ id, onClose }: { id: string; onClose: () => void }) {
  const { can } = useAllowedPages();
  const [c, setC] = useState<any>(null);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [noteError, setNoteError] = useState('');
  const [trial, setTrial] = useState(false);
  const load = useCallback(() => {
    overviewApi.company(id).then((r) => { setC(r.data); setError(''); }).catch((e) => setError(serverMessage(e, 'This company could not be loaded.')));
  }, [id]);
  useEffect(load, [load]);

  const save = async () => {
    if (!note.trim()) return setNoteError('Write the note.');
    setBusy(true);
    try {
      await signupsApi.addNote(id, { text: note.trim() });
      setNote(''); setNoteError(''); load();
    } catch (e) {
      setNoteError(serverMessage(e, 'The note could not be saved.'));
    } finally {
      setBusy(false);
    }
  };

  const off = c && (Boolean(c.deletedAt) || c.status !== 'active');
  return (
    <SidePanel title={c?.name || 'Company'} subtitle={c ? `${c.code} · joined ${day(c.createdAt)}` : undefined} onClose={onClose}>
      {!c ? <p className="p-4 text-sm text-slate-600 dark:text-slate-400">{error || 'Loading'}</p> : (
        <div className="space-y-4 p-4 text-sm text-slate-900 dark:text-slate-100">
          <div className="flex flex-wrap gap-2">
            <TrialTag s={c} />
            <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-bold ${off ? 'bg-rose-100 text-rose-800 dark:bg-rose-500/15 dark:text-rose-300' : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300'}`}>{c.deletedAt ? 'Deactivated' : c.status === 'active' ? 'Active' : 'Suspended'}</span>
            <span className="inline-flex rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700 dark:bg-white/10 dark:text-slate-300">{c.signupSource === 'self_signup' ? 'From the website' : 'Made by the platform team'}</span>
          </div>
          {c.admin && (
            <div className="rounded-lg bg-slate-50 p-3 dark:bg-white/5">
              <p className="font-semibold">{c.admin.name}</p>
              <p className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
                {c.admin.phone && <a href={`tel:${c.admin.phone.replace(/[^\d+]/g, '')}`} className="inline-flex items-center gap-1 text-crm-blue hover:underline"><Phone size={13} aria-hidden="true" /> {c.admin.phone}</a>}
                <a href={`mailto:${c.admin.email}`} className="inline-flex min-w-0 items-center gap-1 break-all text-crm-blue hover:underline"><Mail size={13} aria-hidden="true" /> {c.admin.email}</a>
              </p>
            </div>
          )}
          <AccessNote c={c} />
          <dl className="grid grid-cols-3 gap-2">
            {([['Last sign-in', ago(c.lastSignInAt)], ['People', c.counts.users], ['Leads', c.counts.leads], ['Quotations', c.counts.quotations], ['Invoices', c.counts.invoices], ['Errors 7 days', c.errorsWeek]] as [string, React.ReactNode][]).map(([k, v]) => (
              <div key={k} className="rounded-lg border border-slate-200 p-2 dark:border-[#2A3042]"><dt className="text-xs text-slate-600 dark:text-slate-400">{k}</dt><dd className="font-bold">{v}</dd></div>
            ))}
          </dl>
          <div className="flex flex-wrap gap-2">
            {can('trial') && <button type="button" onClick={() => setTrial(true)} className={plainBtn}><Timer size={15} aria-hidden="true" /> Trial</button>}
            {can('impersonate') && !off && accessOpen(c) && <Link to={`/platform/companies?company=${c.id}&do=login`} onClick={onClose} className={plainBtn}><LogIn size={15} aria-hidden="true" /> Login As</Link>}
            <Link to={`/platform/companies/${c.id}`} onClick={onClose} className={plainBtn}><ExternalLink size={15} aria-hidden="true" /> Open the full page</Link>
          </div>
          {can('notes') && (
            <div className="space-y-2 border-t border-slate-200 pt-3 dark:border-[#2A3042]">
              <label htmlFor="panel-note" className="block font-bold">Add a note</label>
              <textarea id="panel-note" rows={2} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="For example: Called, wants GST invoices" className={`${control} w-full`} />
              {noteError && <p role="alert" className="font-semibold text-red-700 dark:text-red-400">{noteError}</p>}
              <div className="flex justify-end"><button type="button" disabled={busy} onClick={() => void save()} className={mainBtn}>Save the note</button></div>
            </div>
          )}
          {c.notes.length > 0 && (
            <ul className="space-y-2">
              {c.notes.slice(0, 3).map((n: any) => (
                <li key={n.id} className="rounded-lg bg-slate-50 px-3 py-2 dark:bg-white/5"><p className="whitespace-pre-wrap break-words">{n.text}</p><p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{n.authorName}, {day(n.createdAt)}</p></li>
              ))}
            </ul>
          )}
        </div>
      )}
      {trial && c && <TrialWindow s={c} onClose={() => setTrial(false)} onSaved={load} />}
    </SidePanel>
  );
}
