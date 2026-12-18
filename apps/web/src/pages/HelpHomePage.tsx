/** Settings > Help: the way to the CRM team. Each card opens its own page. */
import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, ChevronRight, KeyRound, MessageSquare } from 'lucide-react';
import { PageTitle } from '../components/settings/PageTitle';
import api from '../services/api';
import { useFeedbackNews } from '../hooks/useFeedbackNews';

const card = 'group flex items-start gap-4 rounded-2xl border border-slate-200 bg-white p-5 hover:border-crm-blue dark:border-[#2A3042] dark:bg-[#181B26]';

export default function HelpHomePage() {
  const news = useFeedbackNews();
  const [access, setAccess] = useState<{ open: boolean; until: string | null } | null>(null);
  useEffect(() => { api.get('/support-access').then((r) => setAccess(r.data)).catch(() => setAccess(null)); }, []);
  const until = access?.until ? new Date(access.until).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
  const items = [
    { to: '/settings/help/access', icon: KeyRound, title: 'Give the CRM team access', text: 'When something does not work, let the CRM team look inside your company for a short time. You choose how long, and you can stop it.', note: access ? (access.open ? `Open until ${until}` : 'Not given') : '' },
    { to: '/settings/help/chat', icon: MessageSquare, title: 'Chat with the CRM team', text: 'Tell the CRM team about a problem, an idea or a question, and talk with them like in a messenger.', note: news ? `${news} new ${news === 1 ? 'answer' : 'answers'}` : '' },
    { to: '/help', icon: BookOpen, title: 'Guides', text: 'How to use the CRM: leads, quotations, invoices, stock and more.', note: '' },
  ];
  return (
    <div className="space-y-6">
      <PageTitle title="Help" text="Get help from the CRM team." />
      <div className="grid gap-4 md:grid-cols-2">
        {items.map((i) => (
          <Link key={i.to} to={i.to} className={card}>
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-crm-blue/10 text-crm-blue"><i.icon size={20} aria-hidden="true" /></span>
            <span className="min-w-0 flex-1">
              <span className="block text-base font-bold text-slate-900 group-hover:text-crm-blue dark:text-white">{i.title}</span>
              <span className="mt-1 block text-sm text-slate-600 dark:text-slate-400">{i.text}</span>
              {i.note && <span className={`mt-2 inline-flex rounded-full px-2 py-0.5 text-xs font-bold ${i.to.endsWith('chat') ? 'bg-rose-600 text-white' : access?.open ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300' : 'bg-slate-100 text-slate-700 dark:bg-white/10 dark:text-slate-300'}`}>{i.note}</span>}
            </span>
            <ChevronRight size={18} className="mt-1 shrink-0 text-slate-400 group-hover:text-crm-blue" aria-hidden="true" />
          </Link>
        ))}
      </div>
    </div>
  );
}
