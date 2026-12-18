/**
 * "Please check" on the Client Companies page: the dangerous things done on the platform in the last 7 days, who did
 * them, and what to do when one of them was not right. "This was right" hides a line for this person on this device.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { format } from 'date-fns';
import { ShieldAlert } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { usePopup } from '../../contexts/PopupContext';
import { platformApi } from '../../services/api';
import { AccessibleModal } from '../common/AccessibleModal';
import { mainBtn, plainBtn, serverMessage } from '../inventory/inventoryUi';

interface RiskLog {
  id: string;
  timestamp: string;
  actorId: string | null;
  actorName: string | null;
  action: string;
  targetId: string | null;
  targetTenantId: string | null;
  targetTenantCode: string | null;
  summary: string;
  details: string | null;
  ipAddress: string | null;
}

/** Asks the page to open one of its own windows for a company */
export type CompanyFix = 'activate' | 'reset-password' | 'people';

const DAYS = 7;
const company = (l: RiskLog) => l.summary.match(/(?:workspace for|for company|from|in) ([^()]+) \(/)?.[1]?.trim() || l.targetTenantCode || 'a company';
const person = (l: RiskLog) => l.summary.match(/(?:user|password for|administrator|for) ([^()]+?)(?: \(|$)/)?.[1]?.trim() || 'someone';

/** In plain words: "<who> ..." */
function did(l: RiskLog): string {
  const code = l.targetTenantCode ? ` (${l.targetTenantCode})` : '';
  switch (l.action) {
    case 'IMPERSONATION_START': return `went into ${company(l)}${code} and worked there as its administrator`;
    case 'RESET_TENANT_ADMIN_PASSWORD': return `set a new password for the administrator of ${l.targetTenantCode || 'a company'}`;
    case 'SUSPEND_TENANT': return `suspended ${company(l)}${code}. Its people cannot sign in`;
    case 'DELETE_TENANT': return `deactivated ${company(l)}${code}. Its people cannot sign in`;
    case 'PERMANENT_DELETE_TENANT': return `deleted a company for ever${code}`;
    case 'DELETE_TENANT_USER': return `removed ${person(l)} from ${l.targetTenantCode || 'a company'}`;
    default: return l.summary.charAt(0).toLowerCase() + l.summary.slice(1);
  }
}

const TITLE: Record<string, string> = {
  IMPERSONATION_START: 'Went into a company', RESET_TENANT_ADMIN_PASSWORD: 'New password', SUSPEND_TENANT: 'Suspended', DELETE_TENANT: 'Deactivated',
  PERMANENT_DELETE_TENANT: 'Deleted for ever', DELETE_TENANT_USER: 'Person removed', CREATE_PLATFORM_ADMIN: 'New platform admin', DELETE_PLATFORM_ADMIN: 'Platform admin deleted',
  TOGGLE_PLATFORM_ADMIN_ACTIVE: 'Platform admin on or off', RESET_PLATFORM_ADMIN_PASSWORD: 'Platform admin password', PLATFORM_AUDIT_EXPORT: 'Audit log downloaded',
};
const fromWhere = (ip: string | null) => (!ip ? '' : ['::1', '127.0.0.1', '::ffff:127.0.0.1'].includes(ip) ? 'this computer' : `address ${ip.replace('::ffff:', '')}`);

/**
 * mode "line": one short line with the number and a link to the Please check page (for Home).
 * mode "page": every action, and a plain sentence when there is nothing left.
 */
export function RiskAlert({ version, onFix, mode = 'page' }: { version: unknown; onFix: (what: CompanyFix, companyId: string) => void; mode?: 'line' | 'page' }) {
  const { user } = useAuth();
  const { showAlert } = usePopup();
  const navigate = useNavigate();
  const key = `crm_platform_checked_${user?.id}`;
  const [logs, setLogs] = useState<RiskLog[]>([]);
  const [checked, setChecked] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(key) || '[]');
    } catch {
      return [];
    }
  });
  const [open, setOpen] = useState<RiskLog | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    platformApi
      .listAuditLogs({ category: 'risk', outcome: 'success', limit: 50, startDate: new Date(Date.now() - DAYS * 86400000).toISOString() })
      .then(({ data }) => setLogs(data?.logs || []))
      .catch(() => undefined); // the companies below still work without it
  }, []);
  useEffect(load, [load, version]);

  const right = (ids: string[]) => {
    const next = [...new Set([...checked, ...ids])].slice(-300);
    setChecked(next);
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      // without storage it is only hidden until the next visit
    }
  };

  const left = logs.filter((l) => !checked.includes(l.id));
  if (mode === 'line') {
    if (!left.length) return null;
    return (
      <Link to="/platform/checks" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50/70 px-4 py-3 text-sm hover:border-rose-400 dark:border-rose-900/60 dark:bg-rose-950/20">
        <span className="flex items-center gap-2 font-bold text-rose-900 dark:text-rose-200"><ShieldAlert size={18} className="shrink-0" aria-hidden="true" /> Please check: {left.length} important {left.length === 1 ? 'action' : 'actions'} in the last {DAYS} days</span>
        <span className="font-semibold text-rose-800 underline-offset-2 hover:underline dark:text-rose-300">Check them</span>
      </Link>
    );
  }
  if (!left.length && !open) return <p className="rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-900 dark:border-emerald-500/40 dark:bg-emerald-500/10 dark:text-emerald-200">Nothing to check. Every important action of the last {DAYS} days was marked as right.</p>;
  const shown = left; // the page shows every one
  const mine = (l: RiskLog) => Boolean(l.actorId && l.actorId === user?.id);

  const switchOff = async (l: RiskLog) => {
    setBusy(true);
    try {
      await platformApi.toggleAdminActive(l.actorId!, false);
      showAlert(`${l.actorName} is signed out everywhere and cannot sign in. You can switch the account on again under Platform team.`, 'Account switched off', 'success');
      load();
    } catch (err) {
      showAlert(serverMessage(err, 'The account could not be switched off.'), 'Not switched off', 'error');
    } finally {
      setBusy(false);
    }
  };

  /** Puts right what was done; null when there is nothing to put right */
  const repair = (l: RiskLog): { text: string; button?: string; go?: () => void } | null => {
    const id = l.targetTenantId;
    const fix = (what: CompanyFix) => () => {
      setOpen(null);
      if (id) onFix(what, id);
    };
    switch (l.action) {
      case 'IMPERSONATION_START': return { text: 'Ask the company whether something looks different, such as new people, changed prices or bank details. Then set a new password for its administrator.', button: 'Set a new password', go: fix('reset-password') };
      case 'RESET_TENANT_ADMIN_PASSWORD': return { text: 'Someone may know this password now. Set a new one and give it to the real administrator yourself.', button: 'Set a new password', go: fix('reset-password') };
      case 'SUSPEND_TENANT':
      case 'DELETE_TENANT': return { text: 'Nothing is lost. Switch the company on again and its people can sign in at once.', button: 'Switch the company on', go: fix('activate') };
      case 'DELETE_TENANT_USER': return { text: 'Add the person again. They get a new password.', button: 'Open the people', go: fix('people') };
      case 'PERMANENT_DELETE_TENANT': return { text: 'This cannot be undone here. Only a backup from your database provider brings the data back. Ask them today, because old backups are thrown away after some time.' };
      case 'PLATFORM_AUDIT_EXPORT': return { text: 'The file has names, companies and times, but no passwords. Find out where the file is now.' };
      default: return { text: 'Look at the list of platform administrators. Nobody should be there whom you do not know.', button: 'Platform administrators', go: () => navigate('/platform/admins') };
    }
  };

  const step = (n: number, title: string, text: string, action?: React.ReactNode) => (
    <li className="flex gap-3">
      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-200 text-xs font-bold text-slate-800 dark:bg-white/10 dark:text-slate-100">{n}</span>
      <div className="min-w-0 flex-1">
        <p className="font-semibold">{title}</p>
        <p className="mt-0.5 text-slate-700 dark:text-slate-300">{text}</p>
        {action && <div className="mt-2">{action}</div>}
      </div>
    </li>
  );

  const fix = open && repair(open);
  return (
    <>
      {left.length > 0 && (
        <section aria-label="Please check" className="rounded-xl border border-rose-200 bg-rose-50/70 p-4 dark:border-rose-900/60 dark:bg-rose-950/20">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-sm font-bold text-rose-900 dark:text-rose-200">
              <ShieldAlert size={18} className="shrink-0" aria-hidden="true" /> Please check: {left.length} important {left.length === 1 ? 'action' : 'actions'} in the last {DAYS} days
            </h2>
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs font-semibold">
              <button type="button" onClick={() => right(left.map((l) => l.id))} className="text-rose-800 underline-offset-2 hover:underline dark:text-rose-300">All of them were right</button>
              <Link to="/platform/audit-logs" className="text-rose-800 underline-offset-2 hover:underline dark:text-rose-300">Open the audit log</Link>
            </div>
          </div>
          <ul className="mt-3 space-y-2">
            {shown.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rose-100 bg-white p-3 text-sm dark:border-rose-900/40 dark:bg-slate-900/80">
                <div className="min-w-0 flex-1 basis-72">
                  <p className="text-slate-900 dark:text-slate-100"><b>{l.actorName || 'Unknown person'}{mine(l) && ' (you)'}</b> {did(l)}.</p>
                  <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">{[format(new Date(l.timestamp), 'dd MMM yyyy, HH:mm'), fromWhere(l.ipAddress) && `from ${fromWhere(l.ipAddress)}`].filter(Boolean).join(', ')}</p>
                </div>
                <div className="flex gap-2">
                  <button type="button" onClick={() => right([l.id])} className={`${plainBtn} !px-3 !py-1.5 !text-xs`}>This was right</button>
                  <button type="button" onClick={() => setOpen(l)} className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-red-700">Fix it</button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {open && (
        <AccessibleModal isOpen onClose={() => setOpen(null)} title="What to do now" subtitle={TITLE[open.action] || open.action} icon={<ShieldAlert size={18} />} maxWidth="max-w-lg">
          <div className="space-y-5 p-4 text-sm text-slate-900 dark:text-slate-100 sm:p-5">
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 rounded-lg bg-slate-100 p-3 dark:bg-white/5">
              {([['Who', `${open.actorName || 'Unknown person'}${mine(open) ? ' (your account)' : ''}`], ['What', `${did(open).charAt(0).toUpperCase()}${did(open).slice(1)}.`], ['When', format(new Date(open.timestamp), 'dd MMM yyyy, HH:mm')], ['From', fromWhere(open.ipAddress)]] as const).filter(([, v]) => v).map(([k, v]) => (
                <React.Fragment key={k}>
                  <dt className="font-semibold text-slate-600 dark:text-slate-400">{k}</dt>
                  <dd className="min-w-0 break-words">{v}</dd>
                </React.Fragment>
              ))}
            </dl>
            <ol className="space-y-4">
              {mine(open)
                ? step(1, 'Was it not you? Then someone uses your account', 'Change your password now. All your other devices are signed out.', <button type="button" onClick={() => navigate('/platform/account?tab=security')} className={mainBtn}>Change my password</button>)
                : open.actorId
                  ? step(1, `Ask ${open.actorName || 'this person'}`, 'Call them; do not write to the same email account. If they did not do it, switch their account off first. You can switch it on again later.', <button type="button" disabled={busy} onClick={() => void switchOff(open)} className="rounded-lg bg-red-600 px-3 py-2 text-sm font-bold text-white hover:bg-red-700 disabled:opacity-50">{busy ? 'Switching off' : `Switch off ${open.actorName || 'the account'}`}</button>)
                  : step(1, 'It is not known who did this', 'Change the passwords of all platform administrators.', <button type="button" onClick={() => navigate('/platform/admins')} className={mainBtn}>Platform administrators</button>)}
              {fix && step(2, 'Put it right', fix.text, fix.button && <button type="button" onClick={fix.go} className={plainBtn}>{fix.button}</button>)}
              {step(3, 'See what else happened', open.targetTenantCode ? `Everything done on the platform for ${open.targetTenantCode}.` : 'Everything this person did.', <button type="button" onClick={() => navigate(`/platform/audit-logs?${open.targetTenantCode ? `company=${encodeURIComponent(open.targetTenantCode)}` : `search=${encodeURIComponent(open.actorName || '')}`}`)} className={plainBtn}>Open the audit log</button>)}
            </ol>
            <div className="flex justify-end gap-2 border-t border-slate-200 pt-4 dark:border-[#2A3042]">
              <button type="button" onClick={() => setOpen(null)} className={plainBtn}>Close</button>
              <button type="button" onClick={() => { right([open.id]); setOpen(null); }} className={mainBtn}>It is solved</button>
            </div>
          </div>
        </AccessibleModal>
      )}
    </>
  );
}
