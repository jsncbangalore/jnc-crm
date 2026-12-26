/* --- C2PA CONTENT CREDENTIALS & PROVENANCE NOTICE ---
 * c2pa.action: 'c2pa.created'
 * c2pa.ai_training: 'disallowed'
 * c2pa.do_not_train: true
 * rights: 'All rights reserved by original author. Automated AI scraping without license is prohibited.'
 * ----------------------------------------------------- */

import React, { useEffect, useState } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import AuthLayout from '../components/layout/AuthLayout';
import AuthLoginForm, { isSignInExitHeld } from '../components/auth/AuthLoginForm';
import { useAuth } from '../contexts/AuthContext';
import { hasSessionIndicator } from '../services/api';
import { isPlatformOwner, getRoleRedirectPath } from '../utils/roles';
import { clearStaleTabKeys } from '../utils/sessionSync';

export { getRoleRedirectPath };

export default function LoginPage() {
  const { isAuthenticated, user, isLoading } = useAuth();
  const location = useLocation();
  const prefillEmail = typeof (location.state as any)?.email === 'string' ? (location.state as any).email : undefined;

  // A saved login is still being restored (slow when the server is waking up): do not ask to sign in again yet
  const [restoring, setRestoring] = useState(() => hasSessionIndicator(false));

  // Clear stale tab keys when login page loads so stale cross-tab markers never block sign-in
  useEffect(() => {
    clearStaleTabKeys();
  }, []);

  // If already authenticated, redirect directly to user workspace
  // (not while the sign-in exit animation is playing — the form navigates itself when it ends)
  if (!isLoading && isAuthenticated && user && !isSignInExitHeld()) {
    const hasConflictBanner =
      typeof window !== 'undefined' && sessionStorage.getItem('crm_session_conflict_banner') === 'true';
    if (!hasConflictBanner) {
      const dest =
        (isPlatformOwner(user) || user.role === 'platform_super_admin') && !user.tenantId
          ? '/platform/home'
          : ((user as any).redirectPath || getRoleRedirectPath(user));
      return <Navigate to={dest} replace />;
    }
  }

  if (isLoading && restoring) {
    return (
      <AuthLayout>
        <div role="status" className="py-10 text-center">
          <div className="mx-auto h-8 w-8 rounded-full border-2 border-slate-300 border-t-blue-600 animate-spin" />
          <p className="mt-4 text-sm font-semibold text-slate-800 dark:text-slate-100">Opening your account...</p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Checking your saved login. This can take up to a minute.</p>
          <button type="button" onClick={() => setRestoring(false)} className="mt-5 text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline">
            Sign in again instead
          </button>
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout>
      <AuthLoginForm portal="company" initialIdentifier={prefillEmail} />
    </AuthLayout>
  );
}
