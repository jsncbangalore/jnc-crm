/**
 * How many feedback answers wait for this person (CRM user), or how much new feedback waits for the platform team.
 * Asked when the app opens, when the window comes back and after a change ("crm:feedback"); never in a loop.
 */
import { useEffect, useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { feedbackApi, platformFeedbackApi } from '../services/api';
import { useAllowedPages } from './useAllowedPages';

export const FEEDBACK_CHANGED = 'crm:feedback';
export const feedbackChanged = () => window.dispatchEvent(new Event(FEEDBACK_CHANGED));

export function useFeedbackNews(): number {
  const { user, isImpersonating } = useAuth();
  const { isPlatform, can } = useAllowedPages();
  const mayRead = !isPlatform || can('feedback');
  const [count, setCount] = useState(0);
  const id = user?.id;

  useEffect(() => {
    if (!id || isImpersonating || !mayRead) return setCount(0);
    let last = 0;
    const ask = (force?: boolean) => {
      if (!force && Date.now() - last < 60000) return;
      last = Date.now();
      (isPlatform ? platformFeedbackApi.newCount() : feedbackApi.unread()).then((r) => setCount(r.data?.count || 0)).catch(() => undefined);
    };
    const now = () => ask(true);
    const back = () => document.visibilityState === 'visible' && ask();
    now();
    window.addEventListener(FEEDBACK_CHANGED, now);
    document.addEventListener('visibilitychange', back);
    return () => {
      window.removeEventListener(FEEDBACK_CHANGED, now);
      document.removeEventListener('visibilitychange', back);
    };
  }, [id, isPlatform, isImpersonating, mayRead]);

  return count;
}
