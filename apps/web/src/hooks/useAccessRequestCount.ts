/** How many access requests wait for this admin or sub-admin (Settings badge). Asked when shown and every minute. */
import { useEffect, useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { accessRequestsApi } from '../services/api';

export const ACCESS_REQUESTS_CHANGED = 'crm:access-requests';

export function useAccessRequestCount(): number {
  const { user, isImpersonating } = useAuth();
  const [n, setN] = useState(0);
  const role = String(user?.role || '');
  const may = Boolean(user) && !isImpersonating && /admin/.test(role) && role !== 'platform_super_admin'; // the server answers 0 for anybody else
  useEffect(() => {
    if (!may) { setN(0); return; }
    const ask = () => accessRequestsApi.count().then((r) => setN(r.data?.count || 0)).catch(() => undefined);
    ask();
    const t = setInterval(() => document.visibilityState === 'visible' && ask(), 60000);
    window.addEventListener(ACCESS_REQUESTS_CHANGED, ask);
    return () => { clearInterval(t); window.removeEventListener(ACCESS_REQUESTS_CHANGED, ask); };
  }, [may]);
  return n;
}
