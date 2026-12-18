/**
 * While the CRM team is inside a company (Login As), every page they open is noted for the company's
 * Help > Access ("Pages they opened"). Does nothing for anybody else.
 */
import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import api from '../services/api';

export function useInsidePageLog() {
  const { isImpersonating } = useAuth();
  const { pathname } = useLocation();
  useEffect(() => {
    if (!isImpersonating) return;
    api.post('/inside/page', { path: pathname }, { isBackground: true } as any).catch(() => undefined);
  }, [isImpersonating, pathname]);
}
