/**
 * How many chat answers wait for this person (CRM user), or how much new feedback waits for the platform team.
 * One shared check for the whole screen: when the app opens, every 30 seconds while the window is visible,
 * when the window comes back, and right after a change ("crm:feedback").
 */
import { useEffect, useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { feedbackApi, platformFeedbackApi } from '../services/api';
import { useAllowedPages } from './useAllowedPages';

export const FEEDBACK_CHANGED = 'crm:feedback';
export const feedbackChanged = () => window.dispatchEvent(new Event(FEEDBACK_CHANGED));

const EVERY = 30000;
let shared = { key: '', count: 0, last: 0 };
const listeners = new Set<(n: number) => void>();
let timer: ReturnType<typeof setInterval> | null = null;

function ask(key: string, platform: boolean, force = false) {
  if (!key) return;
  if (!force && Date.now() - shared.last < 10000) return;
  shared.last = Date.now();
  (platform ? platformFeedbackApi.newCount() : feedbackApi.unread())
    .then((r) => { if (shared.key !== key) return; shared.count = r.data?.count || 0; listeners.forEach((l) => l(shared.count)); })
    .catch(() => undefined);
}

export function useFeedbackNews(): number {
  const { user, isImpersonating } = useAuth();
  const { isPlatform, can } = useAllowedPages();
  const mayRead = !isPlatform || can('feedback');
  const key = user?.id && !isImpersonating && mayRead ? `${isPlatform ? 'p' : 'c'}:${user.id}` : '';
  const [count, setCount] = useState(shared.key === key ? shared.count : 0);

  useEffect(() => {
    if (!key) { setCount(0); return; }
    if (shared.key !== key) { shared = { key, count: 0, last: 0 }; }
    listeners.add(setCount);
    setCount(shared.count);
    ask(key, isPlatform, shared.last === 0);
    const now = () => ask(key, isPlatform, true);
    const back = () => document.visibilityState === 'visible' && ask(key, isPlatform);
    window.addEventListener(FEEDBACK_CHANGED, now);
    document.addEventListener('visibilitychange', back);
    if (!timer) timer = setInterval(() => { if (document.visibilityState === 'visible') ask(shared.key, shared.key.startsWith('p'), true); }, EVERY);
    return () => {
      listeners.delete(setCount);
      window.removeEventListener(FEEDBACK_CHANGED, now);
      document.removeEventListener('visibilitychange', back);
      if (!listeners.size && timer) { clearInterval(timer); timer = null; }
    };
  }, [key, isPlatform]);

  return count;
}
