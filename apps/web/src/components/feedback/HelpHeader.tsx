/**
 * The blue band on top of every Help page (Settings > Help): title, the CRM team's status, and tabs to
 * Help · Chat · Book a time · Access. The home page puts the helper inside it (children).
 */
import React, { useEffect, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { WELCOME_TOUR_FLAG } from '../onboarding/WelcomeTour';
import { CalendarClock, KeyRound, LifeBuoy, MessageSquare } from 'lucide-react';
import { bookingsApi } from '../../services/api';
import { useFeedbackNews } from '../../hooks/useFeedbackNews';

export interface TeamStatus { open: boolean; next: string | null; text: string }

let cached: { at: number; s: TeamStatus } | null = null;
/** Is the CRM team at work now (asked at most once a minute for the whole screen) */
export function useTeamStatus(): TeamStatus | null {
  const [s, setS] = useState<TeamStatus | null>(cached?.s || null);
  useEffect(() => {
    if (cached && Date.now() - cached.at < 60000) return;
    bookingsApi.status().then((r) => { cached = { at: Date.now(), s: r.data }; setS(r.data); }).catch(() => undefined);
  }, []);
  return s;
}

export const nextText = (s: TeamStatus) => (s.next ? new Date(s.next).toLocaleString('en-IN', { weekday: 'long', hour: 'numeric', minute: '2-digit' }) : '');

export function TeamStatusTag({ status, onDark }: { status: TeamStatus | null; onDark?: boolean }) {
  if (!status) return null;
  const base = 'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold';
  if (onDark) return <span className={`${base} bg-white/15 text-white ring-1 ring-white/25`}><span className={`h-2 w-2 rounded-full ${status.open ? 'bg-emerald-300 shadow-[0_0_0_3px_rgba(110,231,183,0.3)]' : 'bg-slate-300'}`} aria-hidden="true" />{status.open ? 'CRM team is at work now' : `CRM team is back ${nextText(status)}`}</span>;
  return status.open
    ? <span className={`${base} bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300`}><span className="h-2 w-2 rounded-full bg-emerald-500" aria-hidden="true" /> CRM team is at work now</span>
    : <span className={`${base} bg-slate-100 text-slate-700 dark:bg-white/10 dark:text-slate-300`}><span className="h-2 w-2 rounded-full bg-slate-400" aria-hidden="true" /> CRM team is back {nextText(status)}</span>;
}

const TABS = [
  { to: '/support', label: 'Help', icon: LifeBuoy },
  { to: '/support/chat', label: 'Chat', icon: MessageSquare },
  { to: '/support/book', label: 'Book a time', icon: CalendarClock },
  { to: '/support/access', label: 'Access', icon: KeyRound },
];

export default function HelpHeader({ title, text, children }: { title: string; text?: string; children?: React.ReactNode }) {
  const { pathname } = useLocation();
  const status = useTeamStatus();
  const news = useFeedbackNews();
  return (
    <header className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-crm-blue via-blue-600 to-indigo-700 text-white shadow-lg shadow-blue-900/10">
      {/* soft circles behind */}
      <span className="pointer-events-none absolute -right-16 -top-20 h-64 w-64 rounded-full bg-white/10" aria-hidden="true" />
      <span className="pointer-events-none absolute -bottom-24 right-40 h-48 w-48 rounded-full bg-white/5" aria-hidden="true" />
      <div className="relative px-5 pb-4 pt-5 sm:px-7 sm:pt-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-2xl font-extrabold tracking-tight !text-white sm:text-[28px]">{title}</h1>
            {text && <p className="mt-1 max-w-2xl text-sm text-blue-100">{text}</p>}
          </div>
          <TeamStatusTag status={status} onDark />
        </div>
        {children && <div className="mt-5">{children}</div>}
        <nav aria-label="Help" className="-mx-1 mt-5 flex gap-1 overflow-x-auto px-1 pb-0.5">
          {TABS.map((t) => {
            const on = pathname === t.to;
            return (
              <Link key={t.to} to={t.to} aria-current={on ? 'page' : undefined}
                className={`inline-flex shrink-0 items-center gap-2 rounded-full px-3.5 py-1.5 text-sm font-bold transition ${on ? 'bg-white !text-crm-blue shadow' : '!text-white/90 hover:bg-white/15'}`}>
                <t.icon size={15} aria-hidden="true" /> {t.label}
                {t.label === 'Chat' && news > 0 && <span className="rounded-full bg-rose-500 px-1.5 text-[11px] leading-[18px] text-white" aria-label={`${news} new`}>{news}</span>}
              </Link>
            );
          })}
        </nav>
      </div>
    </header>
  );
}

/** The Help pages sit in the middle of their own full page */
export function HelpFrame({ children }: { children: React.ReactNode }) {
  return <div className="mx-auto w-full max-w-6xl pb-6">{children}</div>;
}

/** Old addresses (/settings/help/...) go to the same Help page at /support/... */
export function ToSupport() {
  const { pathname, search } = useLocation();
  return <Navigate to={pathname.replace(/^\/settings\/help/, '/support') + search} replace />;
}

/** "Show me around": the tour lives in the CRM's main screen, so go there and start it */
export function useStartTour() {
  const navigate = useNavigate();
  return () => {
    try { sessionStorage.setItem(WELCOME_TOUR_FLAG, '1'); } catch { /* private mode */ }
    navigate('/');
  };
}
