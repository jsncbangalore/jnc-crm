/** Pieces shared by the person's Feedback page and the platform Feedback page */
import React from 'react';
import { Bug, HelpCircle, Lightbulb } from 'lucide-react';

export const KINDS = [
  { key: 'problem', label: 'Problem', icon: Bug, look: 'bg-rose-100 text-rose-800 dark:bg-rose-500/15 dark:text-rose-300' },
  { key: 'idea', label: 'Idea', icon: Lightbulb, look: 'bg-amber-100 text-amber-900 dark:bg-amber-500/15 dark:text-amber-300' },
  { key: 'question', label: 'Question', icon: HelpCircle, look: 'bg-sky-100 text-sky-900 dark:bg-sky-500/15 dark:text-sky-300' },
] as const;

export const Kind = ({ kind }: { kind: string }) => {
  const k = KINDS.find((x) => x.key === kind) || KINDS[2];
  return (
    <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-xs font-bold ${k.look}`}>
      <k.icon size={12} aria-hidden="true" /> {k.label}
    </span>
  );
};

/** For the person: what happens with their feedback */
export const USER_STATUS: Record<string, string> = { new: 'Sent', working: 'We are working on it', solved: 'Solved' };
/** For the platform team */
export const TEAM_STATUS: Record<string, string> = { new: 'New', working: 'Working on it', solved: 'Solved' };

export const StatusTag = ({ status, words }: { status: string; words: Record<string, string> }) => (
  <span className={`inline-flex shrink-0 rounded-full px-2 py-0.5 text-xs font-bold ${status === 'solved' ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300' : status === 'working' ? 'bg-blue-100 text-blue-800 dark:bg-blue-500/15 dark:text-blue-300' : 'bg-slate-200 text-slate-800 dark:bg-white/10 dark:text-slate-200'}`}>
    {words[status] || status}
  </span>
);

export const when = (d: string) => new Date(d).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

export interface Message {
  id: string;
  fromPlatform: boolean;
  internal?: boolean;
  authorName: string;
  text: string;
  createdAt: string;
}

/** The talk, oldest first. `mine` says which side is the reader's own. */
export function Talk({ first, messages, mine }: { first: { name: string; text: string; at: string }; messages: Message[]; mine: 'user' | 'platform' }) {
  const all = [{ id: 'first', fromPlatform: false, authorName: first.name, text: first.text, createdAt: first.at } as Message, ...messages];
  return (
    <ol className="space-y-3" aria-label="Messages">
      {all.map((m) => {
        const own = m.fromPlatform === (mine === 'platform');
        return (
          <li key={m.id} className={`flex ${own ? 'justify-end' : 'justify-start'}`}>
            <div className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm ${m.internal ? 'border border-dashed border-amber-400 bg-amber-50 text-amber-950 dark:border-amber-500/50 dark:bg-amber-500/10 dark:text-amber-100' : own ? 'bg-crm-blue text-white' : 'bg-slate-100 text-slate-900 dark:bg-white/10 dark:text-slate-100'}`}>
              <p className={`mb-0.5 text-xs font-semibold ${own && !m.internal ? 'text-white/85' : 'opacity-75'}`}>
                {m.internal ? `Note for the team, by ${m.authorName}` : m.fromPlatform && mine === 'user' ? `${m.authorName}, CRM team` : m.authorName} · {when(m.createdAt)}
              </p>
              <p className="whitespace-pre-wrap break-words">{m.text}</p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
