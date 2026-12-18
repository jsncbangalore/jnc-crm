/**
 * Help (/support). A blue header with the helper (ask first, then a person or a booked time), then the ways to the team; quick answers by topic
 * beside what is new; and a last "still need help" strip. Answers and news live in config/helpContent.ts.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  LucideIcon, CalendarClock, ChevronDown, ChevronRight, Compass, Mail, MessageCircle, MessageSquare, Phone, Sparkles,
} from 'lucide-react';
import HelpAssistant from '../components/feedback/HelpAssistant';
import HelpHeader, { useStartTour, useTeamStatus } from '../components/feedback/HelpHeader';
import { useFeedbackNews } from '../hooks/useFeedbackNews';
import { useAuth } from '../contexts/AuthContext';
import { HELP_ANSWERS, HELP_TOPICS, HelpAnswer, markNewsSeen, newsSeen, WHATS_NEW } from '../config/helpContent';
import { PUBLIC_CONTACT, realContact } from '../config/publicContact';

const card = 'rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-[#2A3042] dark:bg-[#181B26]';
const tag = 'inline-flex items-center rounded-full px-2 py-0.5 text-xs font-bold';
const FIRST = 6; // answers shown before "Show all"
const day = (d: string) => new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });

export default function HelpHomePage() {
  const news = useFeedbackNews();
  const { user, isImpersonating } = useAuth();
  const status = useTeamStatus();
  const startTour = useStartTour();
  const [topic, setTopic] = useState('All');
  const [all, setAll] = useState(false);
  const [open, setOpen] = useState('');
  const [seenBefore] = useState(newsSeen);

  useEffect(() => { if (!isImpersonating) markNewsSeen(); }, [isImpersonating]);

  const answers = useMemo(() => HELP_ANSWERS.filter((a) => topic === 'All' || a.topic === topic), [topic]);
  const shown = all ? answers : answers.slice(0, FIRST);
  const anyContact = realContact.email || realContact.phone || realContact.whatsapp;
  const first = (user?.name || '').split(' ')[0];

  return (
    <div className="space-y-6">
      <HelpHeader title={first ? `Hi ${first}, how can we help?` : 'How can we help?'} text="Ask the helper first. If it cannot help, chat with the CRM team or book a time with them.">
        <HelpAssistant status={status} impersonating={Boolean(isImpersonating)} />
      </HelpHeader>

      {/* ways to the CRM team */}
      <section aria-labelledby="help-ways">
        <h2 id="help-ways" className="mb-3 text-base font-bold text-slate-900 dark:text-white">Get in touch</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Tile to="/support/chat" icon={MessageSquare} tone="blue" title="Chat with the CRM team" text="Answers appear by themselves." badge={news ? `${news} new` : ''} />
          <Tile to="/support/book" icon={CalendarClock} tone="violet" title="Book a time" text="A call or a video meeting." />
          <Tile onClick={startTour} icon={Compass} tone="amber" title="Show me around" text="The short tour of the CRM, again." />
          <div className={`${card} flex items-start gap-3 p-4`}>
            <IconBox icon={Phone} tone="emerald" />
            <div className="min-w-0 text-sm">
              <p className="font-bold text-slate-900 dark:text-white">Contact the CRM team</p>
              {anyContact ? (
                <div className="mt-1 space-y-1 text-slate-700 dark:text-slate-300">
                  {realContact.phone && <a href={`tel:${realContact.phone.replace(/\s/g, '')}`} className="flex items-center gap-1.5 hover:text-crm-blue"><Phone size={13} aria-hidden="true" /> {realContact.phone}</a>}
                  {realContact.whatsapp && <a href={`https://wa.me/${realContact.whatsapp.replace(/\D/g, '')}`} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1.5 hover:text-crm-blue"><MessageCircle size={13} aria-hidden="true" /> WhatsApp {realContact.whatsapp}</a>}
                  {realContact.email && <a href={`mailto:${realContact.email}`} className="flex items-center gap-1.5 break-all hover:text-crm-blue"><Mail size={13} aria-hidden="true" /> {realContact.email}</a>}
                  <p className="text-xs text-slate-500 dark:text-slate-400">{PUBLIC_CONTACT.hours}</p>
                </div>
              ) : <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">The quickest way is the chat: the CRM team answers there. {status?.text}</p>}
            </div>
          </div>
        </div>
      </section>

      {/* quick answers beside what's new */}
      <div className="grid items-start gap-6 xl:grid-cols-3">
        <section aria-labelledby="help-answers" className={`${card} xl:col-span-2`}>
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-4">
            <h2 id="help-answers" className="text-base font-bold text-slate-900 dark:text-white">Quick answers</h2>
            <div className="flex flex-wrap gap-1" role="group" aria-label="Topic">
              {['All', ...HELP_TOPICS].map((t) => (
                <button key={t} type="button" aria-pressed={topic === t} onClick={() => { setTopic(t); setOpen(''); setAll(false); }}
                  className={`rounded-full px-2.5 py-1 text-xs font-bold ${topic === t ? 'bg-crm-blue text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-white/5 dark:text-slate-300 dark:hover:bg-white/10'}`}>{t}</button>
              ))}
            </div>
          </div>
          <ul className="grid items-start gap-2 p-4 sm:grid-cols-2">
            {shown.map((a) => <Answer key={a.key} a={a} open={open === a.key} onToggle={() => setOpen(open === a.key ? '' : a.key)} />)}
          </ul>
          {answers.length > FIRST && (
            <div className="px-4 pb-4">
              <button type="button" onClick={() => { setAll(!all); setOpen(''); }} className="w-full rounded-xl border border-dashed border-slate-300 py-2 text-sm font-bold text-crm-blue hover:bg-slate-50 dark:border-[#2A3042] dark:hover:bg-white/5">
                {all ? 'Show fewer' : `Show all ${answers.length}`}
              </button>
            </div>
          )}
        </section>

        <section aria-labelledby="help-news" className={`${card} h-fit p-5`}>
          <h2 id="help-news" className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-white"><Sparkles size={17} className="text-amber-500" aria-hidden="true" /> What&apos;s new</h2>
          <ol className="relative mt-4 space-y-5 border-l-2 border-slate-100 pl-5 dark:border-[#2A3042]">
            {WHATS_NEW.map((n) => (
              <li key={n.date + n.title} className="relative">
                <span className={`absolute -left-[27px] top-1 h-3 w-3 rounded-full ring-4 ring-white dark:ring-[#181B26] ${n.date > seenBefore ? 'bg-amber-400' : 'bg-crm-blue'}`} aria-hidden="true" />
                <p className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">{day(n.date)}{n.date > seenBefore && <span className={`${tag} bg-amber-400 text-amber-950`}>New</span>}</p>
                <p className="mt-0.5 text-sm font-bold text-slate-900 dark:text-white">{n.title}</p>
                <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-400">{n.text}</p>
                {n.link && <Link to={n.link.to} className="mt-1 inline-flex items-center gap-1 text-sm font-semibold text-crm-blue hover:underline">{n.link.label} <ChevronRight size={14} aria-hidden="true" /></Link>}
              </li>
            ))}
          </ol>
        </section>
      </div>

      {/* still stuck */}
      {!isImpersonating && (
        <div className="flex flex-col items-start gap-4 rounded-2xl bg-slate-900 p-5 text-white sm:flex-row sm:items-center dark:bg-[#1E2230]">
          <div className="flex-1">
            <p className="text-base font-bold !text-white">Still need help?</p>
            <p className="text-sm text-slate-300">The CRM team is happy to help. {status?.text}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link to="/support/chat?new=1" className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2 text-sm font-bold text-slate-900 hover:bg-slate-100"><MessageSquare size={15} aria-hidden="true" /> Start a chat</Link>
            <Link to="/support/book" className="inline-flex items-center gap-2 rounded-xl bg-white/10 px-4 py-2 text-sm font-bold text-white ring-1 ring-white/25 hover:bg-white/20"><CalendarClock size={15} aria-hidden="true" /> Book a time</Link>
          </div>
        </div>
      )}
    </div>
  );
}

const TONES: Record<string, string> = {
  blue: 'bg-blue-100 text-crm-blue dark:bg-blue-500/15 dark:text-blue-300',
  violet: 'bg-violet-100 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300',
  amber: 'bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300',
  emerald: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300',
  slate: 'bg-slate-100 text-slate-600 dark:bg-white/10 dark:text-slate-300',
};

function IconBox({ icon: I, tone }: { icon: LucideIcon; tone: string }) {
  return <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${TONES[tone]}`} aria-hidden="true"><I size={20} /></span>;
}

function Tile({ to, onClick, icon, tone, title, text, badge }: { to?: string; onClick?: () => void; icon: LucideIcon; tone: string; title: string; text: string; badge?: string }) {
  const inner = (
    <>
      <IconBox icon={icon} tone={tone} />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2 text-sm font-bold text-slate-900 group-hover:text-crm-blue dark:text-white">{title}{badge && <span className={`${tag} bg-rose-600 text-white`}>{badge}</span>}</span>
        <span className="mt-0.5 block text-xs text-slate-600 dark:text-slate-400">{text}</span>
      </span>
      <ChevronRight size={16} className="mt-1 shrink-0 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-crm-blue" aria-hidden="true" />
    </>
  );
  const cls = `${card} group flex w-full items-start gap-3 p-4 text-left transition hover:-translate-y-0.5 hover:border-crm-blue/50 hover:shadow-md`;
  return to ? <Link to={to} className={cls}>{inner}</Link> : <button type="button" onClick={onClick} className={cls}>{inner}</button>;
}

function Answer({ a, open, onToggle }: { a: HelpAnswer; open: boolean; onToggle: () => void }) {
  const startTour = useStartTour();
  return (
    <li className={`rounded-xl border transition ${open ? 'border-crm-blue/40 bg-blue-50/60 dark:border-crm-blue/40 dark:bg-crm-blue/10' : 'border-slate-200 hover:border-crm-blue/40 dark:border-[#2A3042]'}`}>
      <button type="button" onClick={onToggle} aria-expanded={open} className="flex w-full items-center gap-2 px-3.5 py-2.5 text-left text-sm font-semibold text-slate-900 dark:text-white">
        <span className="flex-1">{a.q}</span>
        <ChevronDown size={16} className={`shrink-0 text-slate-400 transition-transform ${open ? 'rotate-180 text-crm-blue' : ''}`} aria-hidden="true" />
      </button>
      {open && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3.5 pb-3 text-sm text-slate-700 dark:text-slate-300">
          <p className="w-full">{a.a}</p>
          {a.key === 'tour' && <button type="button" onClick={startTour} className="inline-flex items-center gap-1 font-bold text-crm-blue hover:underline"><Compass size={14} aria-hidden="true" /> Show me around</button>}
          {a.link && <Link to={a.link.to} className="inline-flex items-center gap-1 font-bold text-crm-blue hover:underline">{a.link.label} <ChevronRight size={14} aria-hidden="true" /></Link>}
        </div>
      )}
    </li>
  );
}
