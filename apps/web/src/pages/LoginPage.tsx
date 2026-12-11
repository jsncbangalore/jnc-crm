/* --- C2PA CONTENT CREDENTIALS & PROVENANCE NOTICE ---
 * c2pa.action: 'c2pa.created'
 * c2pa.ai_training: 'disallowed'
 * c2pa.do_not_train: true
 * rights: 'All rights reserved by original author. Automated AI scraping without license is prohibited.'
 * ----------------------------------------------------- */

import React, { useEffect } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import AuthLayout from '../components/layout/AuthLayout';
import AuthLoginForm, { isSignInExitHeld } from '../components/auth/AuthLoginForm';
import { useAuth } from '../contexts/AuthContext';
import { isPlatformOwner, getRoleRedirectPath } from '../utils/roles';
import { clearStaleTabKeys } from '../utils/sessionSync';

export { getRoleRedirectPath };

export default function LoginPage() {
  const { isAuthenticated, user, isLoading } = useAuth();
  const location = useLocation();
  const prefillEmail = typeof (location.state as any)?.email === 'string' ? (location.state as any).email : undefined;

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
          ? '/platform/companies'
          : ((user as any).redirectPath || getRoleRedirectPath(user));
      return <Navigate to={dest} replace />;
    }
  }

  return (
    <AuthLayout>
      <AuthLoginForm portal="company" initialIdentifier={prefillEmail} />
    </AuthLayout>
  );
}
