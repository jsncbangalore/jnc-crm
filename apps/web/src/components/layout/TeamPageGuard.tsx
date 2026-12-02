/* --- C2PA CONTENT CREDENTIALS & PROVENANCE NOTICE ---
 * c2pa.action: 'c2pa.created'
 * c2pa.ai_training: 'disallowed'
 * c2pa.do_not_train: true
 * rights: 'All rights reserved by original author. Automated AI scraping without license is prohibited.'
 * ----------------------------------------------------- */

import React, { useState } from 'react';
import { useNavigate, Navigate } from 'react-router-dom';
import { ShieldAlert, LogOut, ArrowRight, Lock, Bell, CheckCircle2 } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useAllowedPages } from '../../hooks/useAllowedPages';
import { COMPANY_PAGE_REGISTRY } from '../../config/page-registry';
import { PAGE_KEY_TO_ROUTE, ROLE_ONLY_PAGE, resolveTeamNavigation } from '../../utils/team-navigation';
import { notificationsApi } from '../../services/api';

export { PAGE_KEY_TO_ROUTE, ROLE_ONLY_PAGE, resolveTeamNavigation };

export default function TeamPageGuard({ pageKey, children }: { pageKey: string | string[]; children: React.ReactNode }) {
  const { logout } = useAuth();
  const { isPlatform, hasPage, hasZeroPages, homePageRoute } = useAllowedPages();
  const navigate = useNavigate();
  const [requesting, setRequesting] = useState(false);
  const [requestFeedback, setRequestFeedback] = useState<string | null>(null);

  const handleRequestAccess = async (requestedKey: string, requestedLabel: string) => {
    setRequesting(true);
    setRequestFeedback(null);
    try {
      const { data } = await notificationsApi.requestAccess({
        pageKey: requestedKey,
        pageLabel: requestedLabel,
      });
      setRequestFeedback(data?.message || 'Permission request sent to Administrator and Sub-Administrator.');
    } catch {
      setRequestFeedback('Failed to send permission request. Please contact your Administrator.');
    } finally {
      setRequesting(false);
    }
  };

  if (isPlatform) {
    return <>{children}</>;
  }

  // 1. User has zero pages assigned (Requirement 2)
  if (hasZeroPages) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-[#0F1117] p-4 select-none">
        <div className="text-center p-8 max-w-md w-full bg-white dark:bg-[#181B26] border border-slate-200 dark:border-[#2A3042] rounded-2xl shadow-xl">
          <div className="w-14 h-14 rounded-2xl bg-amber-500/10 text-amber-500 flex items-center justify-center mx-auto mb-4 border border-amber-500/20">
            <ShieldAlert size={28} />
          </div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white mb-2">No Access Granted</h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 mb-6 leading-relaxed">
            Your account does not have access to any modules yet. Ask your administrator to give you access.
          </p>
          <button
            type="button"
            onClick={() => {
              logout();
              navigate('/login');
            }}
            className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-100 text-white dark:text-slate-900 font-semibold text-sm transition-all shadow-sm"
          >
            <LogOut size={16} />
            <span>Sign Out</span>
          </button>
        </div>
      </div>
    );
  }

  // 2. Direct address to a page that is not granted
  const keys = Array.isArray(pageKey) ? pageKey : [pageKey];
  const hasAccess = keys.some((k) => hasPage(k));
  if (!hasAccess) {
    // If the blocked page is dashboard, seamlessly redirect to user's home landing page
    if (keys.includes('dashboard') && homePageRoute && homePageRoute !== '/dashboard') {
      return <Navigate to={homePageRoute} replace />;
    }

    const primaryKey = keys[0];
    const canonicalKey = primaryKey === 'purchase_bills' ? 'bills' : primaryKey;
    const pageLabel = COMPANY_PAGE_REGISTRY[canonicalKey]?.label || COMPANY_PAGE_REGISTRY[primaryKey]?.label || primaryKey;
    const targetRoute = homePageRoute || '/login';

    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-[#0F1117] p-4 select-none">
        <div className="text-center p-8 max-w-md w-full bg-white dark:bg-[#181B26] border border-slate-200 dark:border-[#2A3042] rounded-2xl shadow-xl">
          <div className="w-14 h-14 rounded-2xl bg-rose-500/10 text-rose-500 flex items-center justify-center mx-auto mb-4 border border-rose-500/20">
            <Lock size={28} />
          </div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white mb-2">No Access</h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 mb-2 leading-relaxed">
            You do not have access to <span className="font-semibold text-slate-900 dark:text-white">{pageLabel}</span>.
          </p>
          <p className="text-xs text-slate-400 dark:text-slate-500 mb-6">
            Ask your administrator if you need permission for this page.
          </p>
          <div className="flex flex-col gap-2">
            <button
              type="button"
              data-testid="request-access-button"
              disabled={requesting || Boolean(requestFeedback)}
              onClick={() => handleRequestAccess(canonicalKey, pageLabel)}
              className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white font-semibold text-sm transition-all shadow-sm cursor-pointer"
            >
              <Bell size={15} />
              <span>{requesting ? 'Sending Request...' : requestFeedback ? 'Request Sent to Admin & Sub-Admin' : `Request Access to ${pageLabel}`}</span>
            </button>
            {requestFeedback && (
              <p className="text-xs text-emerald-600 dark:text-emerald-400 flex items-center justify-center gap-1 py-1">
                <CheckCircle2 size={13} /> {requestFeedback}
              </p>
            )}
            <button
              type="button"
              data-testid="go-home-button"
              onClick={() => navigate(targetRoute)}
              className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-crm-blue hover:bg-crm-blue-dark text-white font-semibold text-sm transition-all shadow-sm"
            >
              <span>Go to your home page</span>
              <ArrowRight size={16} />
            </button>
            <button
              type="button"
              onClick={() => {
                logout();
                navigate('/login');
              }}
              className="w-full inline-flex items-center justify-center gap-2 px-5 py-2 rounded-xl text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white text-xs font-medium transition-all"
            >
              <LogOut size={14} />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
