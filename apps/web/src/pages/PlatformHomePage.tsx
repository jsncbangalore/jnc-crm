/** The platform team's start page: a greeting, what to do today, the numbers that matter, and the newest companies */
import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ChevronRight, KeyRound, MessageSquare, Phone, Timer } from 'lucide-react';
import { RiskAlert } from '../components/platform/RiskAlert';
import { PageHeader } from '../components/platform/PageHeader';
import { useCompanyPanel } from '../components/platform/CompanyPanel';
import { TrialTag, day } from '../components/platform/platformParts';
import { serverMessage } from '../utils/billTotals';
import { overviewApi } from '../services/api';
import { useAllowedPages } from '../hooks/useAllowedPages';
import { useAuth } from '../contexts/AuthContext';

interface Co { id: string; name: string; code: string }
interface Home {
  numbers: Record<'active' | 'suspended' | 'newWeek' | 'onTrial' | 'ending' | 'ended' | 'signedInToday' | 'newFeedback' | 'errorsToday' | 'callsToday', number>;
  calls: (Co & { text: string; nextCallAt: string })[];
  ending: (Co & { trialEndsAt: string })[];
  newest: (Co & { createdAt: string; signupSource: string | null; trialEndsAt: string | null })[];
  feedback: { id: string; kind: string; text: string; userName: string; lastAt: string; tenant: Co }[];
  access: (Co & { supportAccessUntil: string; supportAccessByName: string | null; supportAccessReason: string | null })[];
}
interface Todo { key: string; icon: React.ElementType; title: string; text: string; go: () => void }

const box = 'rounded-xl border border-slate-200 bg-white dark:border-[#2A3042] dark:bg-[#181B26]';

function Tile({ to, n, label, warn }: { to?: string; n: number; label: string; warn?: boolean }) {
  const inner = (
    <>
      <span className="block text-xs font-semibold text-slate-600 dark:text-slate-400">{label}</span>
      <span className={`mt-1 block text-2xl font-black ${warn && n > 0 ? 'text-rose-700 dark:text-rose-400' : 'text-slate-900 dark:text-white'}`}>{n}</span>
    </>
  );
  const look = 'block min-h-[76px] rounded-xl bg-slate-100 p-3 dark:bg-white/5';
  return to ? <Link to={to} className={`${look} hover:ring-1 hover:ring-crm-blue`}>{inner}</Link> : <div className={look}>{inner}</div>;
}

const hello = () => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; };

export default function PlatformHomePage() {
  const navigate = useNavigate();
  const panel = useCompanyPanel();
  const { user } = useAuth();
  const { isOwner, can } = useAllowedPages();
  const [home, setHome] = useState<Home | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    overviewApi.home().then((r) => { setHome(r.data); setError(''); }).catch((e) => setError(serverMessage(e, 'The numbers could not be loaded.')));
  }, []);
  useEffect(load, [load]);
  const n = home?.numbers;

  const todo: Todo[] = home ? [
    ...(can('impersonate') ? (home.access || []).map((c) => ({ key: 'access' + c.id, icon: KeyRound, title: `${c.supportAccessByName || 'The company'} from ${c.name} gave access until ${new Date(c.supportAccessUntil).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}`, text: c.supportAccessReason || '', go: () => panel.open(c.id) })) : []),
    ...home.calls.map((c) => ({ key: 'call' + c.id, icon: Phone, title: `Call ${c.name}`, text: c.text, go: () => panel.open(c.id) })),
    ...home.ending.map((c) => ({ key: 'trial' + c.id, icon: Timer, title: `${c.name}: the trial ends ${day(c.trialEndsAt)}`, text: 'Call them before it ends', go: () => panel.open(c.id) })),
    ...(can('feedback') ? home.feedback.map((f) => ({ key: 'fb' + f.id, icon: MessageSquare, title: `Answer ${f.userName}, ${f.tenant.name}`, text: f.text, go: () => navigate(`/platform/feedback?id=${f.id}`) })) : []),
  ] : [];
  const first = (user?.name || '').split(' ')[0];

  return (
    <div className="space-y-5">
      <PageHeader title={`${hello()}${first ? `, ${first}` : ''}`} text={home ? (todo.length ? `${todo.length} ${todo.length === 1 ? 'thing needs' : 'things need'} you today.` : 'Nothing waits for you today.') : 'What needs you today.'} />
      {error && <p role="alert" className="text-sm font-semibold text-red-700 dark:text-red-400">{error}</p>}

      {isOwner && <RiskAlert version={home} onFix={(what, id) => navigate(`/platform/companies?company=${id}&do=${what}`)} mode="line" />}

      {home && (
        <section className={box} aria-label="To do today">
          <h2 className="border-b border-slate-200 px-4 py-3 text-base font-bold text-slate-900 dark:border-[#2A3042] dark:text-white">To do today</h2>
          {todo.length === 0 ? <p className="px-4 py-4 text-sm text-slate-600 dark:text-slate-400">No calls, ending trials or new feedback. Well done.</p> : (
            <ul className="divide-y divide-slate-100 dark:divide-[#2A3042]/70">
              {todo.map((t) => (
                <li key={t.key}>
                  <button type="button" onClick={t.go} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-slate-50 dark:hover:bg-white/5">
                    <t.icon size={18} className="shrink-0 text-crm-blue" aria-hidden="true" />
                    <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold text-slate-900 dark:text-white">{t.title}</span><span className="block truncate text-xs text-slate-600 dark:text-slate-400">{t.text}</span></span>
                    <ChevronRight size={16} className="shrink-0 text-slate-400" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {n && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Tile to="/platform/insights/companies" n={n.active} label={n.suspended ? `Companies in use (${n.suspended} suspended)` : 'Companies in use'} />
          <Tile to="/platform/insights/new" n={n.newWeek} label="New in the last 7 days" />
          <Tile to="/platform/insights/trials-ending" n={n.ending} label="Trials ending in 3 days" warn />
          <Tile to="/platform/insights/trials-ended" n={n.ended} label="Trials ended, not paid" />
          <Tile to="/platform/insights/signed-in" n={n.signedInToday} label="People signed in today" />
          <Tile to="/platform/insights/calls" n={n.callsToday} label="Calls for today" warn />
          {can('feedback') && <Tile to="/platform/insights/feedback" n={n.newFeedback} label="New feedback" warn />}
          {can('errors') && <Tile to="/platform/insights/errors" n={n.errorsToday} label="Errors people saw today" warn />}
        </div>
      )}

      {home && (
        <section className={box} aria-label="Newest companies">
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-[#2A3042]">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">Newest companies</h2>
            <Link to={can('signups') ? '/platform/signups' : '/platform/companies'} className="text-sm font-semibold text-crm-blue hover:underline">All</Link>
          </div>
          <ul className="divide-y divide-slate-100 dark:divide-[#2A3042]/70">
            {home.newest.map((c) => (
              <li key={c.id}>
                <button type="button" onClick={() => panel.open(c.id)} className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-left hover:bg-slate-50 dark:hover:bg-white/5">
                  <span className="text-sm font-semibold text-slate-900 dark:text-white">{c.name}</span>
                  <span className="text-xs text-slate-500 dark:text-slate-400">{day(c.createdAt)}, {c.signupSource === 'self_signup' ? 'website' : 'made by us'}</span>
                  <TrialTag s={c} />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
