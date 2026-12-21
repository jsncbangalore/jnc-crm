/**
 * One company on one page: who they are, whether they use the CRM, their people, your notes, their feedback and history.
 * The buttons that change the company open the same windows as on the Companies list.
 */
import { PageHeader } from '../components/platform/PageHeader';
import React, { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, KeyRound, LogIn, Mail, NotebookPen, Pencil, Phone, Power, Timer, Users } from 'lucide-react';
import { Kind, StatusTag, TEAM_STATUS } from '../components/feedback/feedbackParts';
import { AccessNote, NotesWindow, Note, TrialTag, TrialWindow, accessOpen, ago, day } from '../components/platform/platformParts';
import { plainBtn } from '../components/inventory/inventoryUi';
import { serverMessage } from '../utils/billTotals';
import { ROLE_LABELS } from '../config/roles-permissions';
import { overviewApi } from '../services/api';
import { useAllowedPages } from '../hooks/useAllowedPages';

interface Person { id: string; name: string; email: string; phone: string | null; role: string; employeeCode: string; isActive: boolean; lastLoginAt: string | null }
interface Company {
  id: string; name: string; code: string; status: string; planTier: string; maxUsers: number; deletedAt: string | null; createdAt: string; signupSource: string | null; trialEndsAt: string | null;
  email: string | null; phone: string | null; address: string | null; city: string | null; state: string | null; gstin: string | null;
  admin: Person | null; counts: Record<'users' | 'leads' | 'quotations' | 'orders' | 'invoices' | 'skus' | 'projects', number>; lastSignInAt: string | null;
  users: Person[]; notes: Note[]; feedback: { id: string; kind: string; text: string; status: string; userName: string; lastAt: string }[];
  history: { id: string; timestamp: string; actorName: string | null; action: string; summary: string }[]; errorsWeek: number;
  whatsapp: { phone: string; health: string | null; healthNote: string | null; healthAt: string | null; quality: string | null } | null; failedDeliveries: number;
  supportAccessUntil: string | null; supportAccessByName: string | null; supportAccessReason: string | null;
}

const box = 'rounded-xl border border-slate-200 bg-white p-4 dark:border-[#2A3042] dark:bg-[#181B26]';
const h2 = 'mb-2 text-base font-bold text-slate-900 dark:text-white';
const role = (r: string) => ROLE_LABELS[r] || r.replace(/_/g, ' ');
const tel = (p: string) => `tel:${p.replace(/[^\d+]/g, '')}`;

export default function PlatformCompanyPage() {
  const { id = '' } = useParams();
  const { isOwner, can } = useAllowedPages();
  const [c, setC] = useState<Company | null>(null);
  const [error, setError] = useState('');
  const [win, setWin] = useState<'notes' | 'trial' | null>(null);
  const load = useCallback(() => {
    overviewApi.company(id).then((r) => { setC(r.data); setError(''); }).catch((e) => setError(serverMessage(e, 'This company could not be loaded.')));
  }, [id]);
  useEffect(load, [load]);
  const act = (what: string) => `/platform/companies?company=${id}&do=${what}`;

  if (!c) return <div className="space-y-3"><Link to="/platform/companies" className="inline-flex items-center gap-1 text-sm font-semibold text-crm-blue"><ArrowLeft size={16} aria-hidden="true" /> All companies</Link>{error ? <p role="alert" className="text-sm font-semibold text-red-700 dark:text-red-400">{error}</p> : <p className="text-sm text-slate-600 dark:text-slate-400">Loading</p>}</div>;
  const off = Boolean(c.deletedAt) || c.status !== 'active';
  const facts: [string, React.ReactNode][] = [
    ['Owner', c.admin ? <>{c.admin.name}{c.admin.phone && <> · <a href={tel(c.admin.phone)} className="text-crm-blue hover:underline">{c.admin.phone}</a></>} · <a href={`mailto:${c.admin.email}`} className="break-all text-crm-blue hover:underline">{c.admin.email}</a></> : 'Nobody yet'],
    ['Company', [c.email, c.phone].filter(Boolean).join(' · ') || '-'],
    ['Address', [c.address, c.city, c.state].filter(Boolean).join(', ') || '-'],
    ['GSTIN', c.gstin || '-'],
    ['Joined', `${day(c.createdAt)}, ${c.signupSource === 'self_signup' ? 'signed up on the website' : 'made by the platform team'}`],
    ['Plan', `${c.planTier}, up to ${c.maxUsers} people`],
  ];
  const use: [string, number | string][] = [
    ['Last sign-in', ago(c.lastSignInAt)], ['People', c.counts.users], ['Leads', c.counts.leads], ['Quotations', c.counts.quotations],
    ['Orders', c.counts.orders], ['Invoices', c.counts.invoices], ['Items', c.counts.skus], ['Errors in 7 days', c.errorsWeek],
  ];

  return (
    <div className="space-y-5">
      <PageHeader back={{ to: '/platform/companies', label: 'All companies' }} title={c.name} text={`Company ${c.code}, joined ${day(c.createdAt)}`} />
      <div className="flex flex-wrap items-center gap-2">
        <TrialTag s={c} />
        <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-bold ${off ? 'bg-rose-100 text-rose-800 dark:bg-rose-500/15 dark:text-rose-300' : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300'}`}>{c.deletedAt ? 'Deactivated' : c.status === 'active' ? 'Active' : 'Suspended'}</span>
      </div>
      <div className="flex flex-wrap gap-2">
        {can('notes') && <button type="button" onClick={() => setWin('notes')} className={plainBtn}><NotebookPen size={15} aria-hidden="true" /> Add a note</button>}
        {can('trial') && <button type="button" onClick={() => setWin('trial')} className={plainBtn}><Timer size={15} aria-hidden="true" /> Trial</button>}
        {can('impersonate') && !off && accessOpen(c) && <Link to={act('login')} className={plainBtn}><LogIn size={15} aria-hidden="true" /> Login As</Link>}
        {can('reset_password') && <Link to={act('reset-password')} className={plainBtn}><KeyRound size={15} aria-hidden="true" /> Reset admin password</Link>}
        {isOwner && (
          <>
            <Link to={act('people')} className={plainBtn}><Users size={15} aria-hidden="true" /> Add or remove people</Link>
            <Link to={act('edit')} className={plainBtn}><Pencil size={15} aria-hidden="true" /> Edit details</Link>
            {!c.deletedAt && <Link to={act('status')} className={plainBtn}><Power size={15} aria-hidden="true" /> {c.status === 'active' ? 'Suspend' : 'Switch on'}</Link>}
          </>
        )}
      </div>

      <AccessNote c={c} />

      <p className={`rounded-lg px-3 py-2 text-sm ${!c.whatsapp ? 'bg-slate-50 text-slate-700 dark:bg-white/5 dark:text-slate-300' : c.whatsapp.health === 'bad' ? 'bg-red-50 text-red-900 dark:bg-red-500/10 dark:text-red-200' : c.whatsapp.health === 'warning' ? 'bg-amber-50 text-amber-900 dark:bg-amber-500/10 dark:text-amber-200' : 'bg-emerald-50 text-emerald-900 dark:bg-emerald-500/10 dark:text-emerald-200'}`}>
        <b>WhatsApp:</b> {!c.whatsapp ? 'not connected.' : `${c.whatsapp.phone || 'connected'} · ${c.whatsapp.health === 'bad' ? 'needs attention' : c.whatsapp.health === 'warning' ? 'works, with a warning' : c.whatsapp.health === 'good' ? 'all checks pass' : 'not checked yet'}.`}
        {c.whatsapp?.healthNote && c.whatsapp.health !== 'good' && <> {c.whatsapp.healthNote}</>}
        {c.failedDeliveries > 0 && <> {c.failedDeliveries} failed {c.failedDeliveries === 1 ? 'delivery' : 'deliveries'} in 7 days (see Errors).</>}
      </p>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className={box} aria-label="Details">
          <h2 className={h2}>Details</h2>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm text-slate-900 dark:text-slate-100">
            {facts.map(([k, v]) => <React.Fragment key={k}><dt className="font-semibold text-slate-600 dark:text-slate-400">{k}</dt><dd className="min-w-0 break-words">{v}</dd></React.Fragment>)}
          </dl>
        </section>
        <section className={box} aria-label="Use">
          <h2 className={h2}>Do they use it?</h2>
          <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {use.map(([k, v]) => <div key={k} className="rounded-lg bg-slate-50 p-2 dark:bg-white/5"><dt className="text-xs font-semibold text-slate-600 dark:text-slate-400">{k}</dt><dd className="text-lg font-black text-slate-900 dark:text-white">{k.startsWith('Errors') && Number(v) > 0 ? <Link to={`/platform/errors?company=${c.id}`} className="text-rose-700 hover:underline dark:text-rose-400">{v}</Link> : v}</dd></div>)}
          </dl>
        </section>
      </div>

      <section className={box} aria-label="People">
        <h2 className={h2}>People ({c.users.length})</h2>
        <div className="overflow-hidden rounded-lg border border-slate-200 dark:border-[#2A3042]">
          <table className="stack-table w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs text-slate-700 dark:bg-[#141722] dark:text-slate-300"><tr><th className="px-3 py-2">Name</th><th className="px-3 py-2">Role</th><th className="px-3 py-2">Last sign-in</th><th className="px-3 py-2">Account</th></tr></thead>
            <tbody className="divide-y divide-slate-100 text-slate-900 dark:divide-[#2A3042]/60 dark:text-slate-100">
              {c.users.map((u) => (
                <tr key={u.id}>
                  <td data-label="Name" className="px-3 py-2"><span className="block font-semibold">{u.name}</span><span className="block break-all text-xs text-slate-500 dark:text-slate-400">{u.email}</span></td>
                  <td data-label="Role" className="px-3 py-2">{role(u.role)}</td>
                  <td data-label="Last sign-in" className="px-3 py-2">{ago(u.lastLoginAt)}</td>
                  <td data-label="Account" className="px-3 py-2">{u.isActive ? 'On' : 'Switched off'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className={box} aria-label="Notes">
          <div className="mb-2 flex items-center justify-between"><h2 className="text-base font-bold text-slate-900 dark:text-white">Your notes</h2>{can('notes') && <button type="button" onClick={() => setWin('notes')} className="text-sm font-semibold text-crm-blue hover:underline">All notes</button>}</div>
          {c.notes.length ? <ul className="space-y-2">{c.notes.map((n) => <li key={n.id} className="rounded-lg bg-slate-50 px-3 py-2 text-sm dark:bg-white/5"><p className="whitespace-pre-wrap break-words text-slate-900 dark:text-slate-100">{n.text}</p><p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{n.authorName}, {day(n.createdAt)}{n.nextCallAt ? ` · call again ${day(n.nextCallAt)}` : ''}</p></li>)}</ul> : <p className="text-sm text-slate-600 dark:text-slate-400">No notes yet.</p>}
        </section>
        <section className={box} aria-label="Feedback">
          <div className="mb-2 flex items-center justify-between"><h2 className="text-base font-bold text-slate-900 dark:text-white">Their feedback</h2><Link to={`/platform/feedback?company=${c.id}&status=all`} className="text-sm font-semibold text-crm-blue hover:underline">All</Link></div>
          {c.feedback.length ? <ul className="-mx-2">{c.feedback.map((f) => <li key={f.id}><Link to={`/platform/feedback?id=${f.id}`} className="flex flex-wrap items-center gap-2 rounded-lg px-2 py-2 text-sm hover:bg-slate-50 dark:hover:bg-white/5"><Kind kind={f.kind} /><span className="min-w-0 flex-1 basis-40 truncate text-slate-900 dark:text-slate-100">{f.text}</span><StatusTag status={f.status} words={TEAM_STATUS} /><span className="text-xs text-slate-500 dark:text-slate-400">{f.userName}</span></Link></li>)}</ul> : <p className="text-sm text-slate-600 dark:text-slate-400">No feedback from this company.</p>}
        </section>
      </div>

      <section className={box} aria-label="History">
        <div className="mb-2 flex items-center justify-between"><h2 className="text-base font-bold text-slate-900 dark:text-white">What the platform team did here</h2><Link to={`/platform/audit-logs?company=${encodeURIComponent(c.code)}`} className="text-sm font-semibold text-crm-blue hover:underline">All in the audit log</Link></div>
        {c.history.length ? <ul className="divide-y divide-slate-100 dark:divide-[#2A3042]/60">{c.history.map((h) => <li key={h.id} className="py-2 text-sm"><p className="break-words text-slate-900 dark:text-slate-100">{h.summary}</p><p className="text-xs text-slate-500 dark:text-slate-400">{h.actorName || 'Website'}, {new Date(h.timestamp).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</p></li>)}</ul> : <p className="text-sm text-slate-600 dark:text-slate-400">Nothing yet.</p>}
      </section>

      {win === 'notes' && can('notes') && <NotesWindow s={c} onClose={() => setWin(null)} onSaved={load} />}
      {win === 'trial' && can('trial') && <TrialWindow s={c} onClose={() => setWin(null)} onSaved={load} />}
    </div>
  );
}
