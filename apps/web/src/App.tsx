import { PAGE_NEEDS, platformCan } from './utils/platformAccess';
import React from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { useAllowedPages } from './hooks/useAllowedPages';
import AppLayout from './components/layout/AppLayout';
import StandaloneLayout from './components/layout/StandaloneLayout';
import SettingsLayout from './components/layout/SettingsLayout';
import TeamPageGuard from './components/layout/TeamPageGuard';
import ForcePasswordResetPage from './pages/ForcePasswordResetPage';
import { isPlatformOwner, getRoleRedirectPath } from './utils/roles';
import { getImpersonationAccessToken, hasSessionIndicator } from './services/api';
import LandingPage from './pages/LandingPage';
import LoginPage from './pages/LoginPage';
import GetStartedPage from './pages/GetStartedPage';
import DashboardPage from './pages/DashboardPage';
import LeadsPage from './pages/LeadsPage';
import StartSetupPage from './pages/StartSetupPage';
import OrdersPage from './pages/OrdersPage';
import InventoryPage from './pages/InventoryPage';
import SuppliersPage from './pages/SuppliersPage';
import PurchaseBillsPage from './pages/PurchaseBillsPage';
import ShipmentsPage from './pages/ShipmentsPage';
import QuotationsPage from './pages/QuotationsPage';

import UsersPage from './pages/UsersPage';
import PublicInquiryPage from './pages/PublicInquiryPage';
import InvoicesPage from './pages/InvoicesPage';
import LedgerPage from './pages/LedgerPage';
import CustomersPage from './pages/CustomersPage';
import BrandingSettingsPage from './pages/BrandingSettingsPage';
import AuditLogsPage from './pages/AuditLogsPage';
import MailAccountsPage from './pages/MailAccountsPage';
import SharedCartPage from './pages/SharedCartPage';
import DailyActivitiesPage from './pages/DailyActivitiesPage';
import ProjectsPage from './pages/ProjectsPage';
import ConvertDocumentPage from './pages/ConvertDocumentPage';
import { PROJECTS_ON } from './utils/business';
import { isInstalledApp } from './utils/installApp';
import ApprovalPage from './pages/ApprovalPage';
import LeadsAnalyticsPage from './pages/analytics/LeadsAnalyticsPage';
import QuotesAnalyticsPage from './pages/analytics/QuotesAnalyticsPage';
import OrdersAnalyticsPage from './pages/analytics/OrdersAnalyticsPage';
import ReceivablesAnalyticsPage from './pages/analytics/ReceivablesAnalyticsPage';
import OverdueAnalyticsPage from './pages/analytics/OverdueAnalyticsPage';
import ActivityAnalyticsPage from './pages/analytics/ActivityAnalyticsPage';
import NotificationsPage from './pages/NotificationsPage';
import PlatformCompaniesPage from './pages/PlatformCompaniesPage';
import PlatformAdminsPage from './pages/PlatformAdminsPage';
import PlatformAuditLogsPage from './pages/PlatformAuditLogsPage';
import PlatformFeedbackPage from './pages/PlatformFeedbackPage';
import PlatformSignupsPage from './pages/PlatformSignupsPage';
import PlatformHomePage from './pages/PlatformHomePage';
import PlatformInsightPage from './pages/PlatformInsightPage';
import PlatformChecksPage from './pages/PlatformChecksPage';
import PlatformErrorsPage from './pages/PlatformErrorsPage';
import PlatformReportsPage from './pages/PlatformReportsPage';
import PlatformAutomationsPage from './pages/PlatformAutomationsPage';
import PlatformCompanyPage from './pages/PlatformCompanyPage';
import HelpChatPage from './pages/HelpChatPage';
import HelpBookPage from './pages/HelpBookPage';
import AccessRequestsPage from './pages/AccessRequestsPage';
import { HelpFrame, ToSupport } from './components/feedback/HelpHeader';
import HelpHomePage from './pages/HelpHomePage';
import SupportAccessPage from './pages/SupportAccessPage';
import PlatformLoginPage from './pages/PlatformLoginPage';
import ForgotPasswordPage from './pages/ForgotPasswordPage';
import ResetPasswordPage from './pages/ResetPasswordPage';
import MyAccountPage from './pages/MyAccountPage';
import SystemErrorsPage from './pages/SystemErrorsPage';
import NotFoundPage from './pages/NotFoundPage';
import CookieConsentPage from './pages/CookieConsentPage';
import FeaturesPage from './pages/FeaturesPage';
import SolutionsPage from './pages/SolutionsPage';
import PricingPage from './pages/PricingPage';
import HelpPage from './pages/HelpPage';
import PrivacyPage from './pages/PrivacyPage';
import TermsPage from './pages/TermsPage';
import ContactPage from './pages/ContactPage';
import DedicatedPrintPage from './pages/DedicatedPrintPage';
import CookieConsentBanner from './components/common/CookieConsentBanner';
import ReconnectingBanner from './components/common/ReconnectingBanner';
import RobotsMetaHandler from './components/common/RobotsMetaHandler';
import { PopupProvider } from './contexts/PopupContext';
import { QuickCreateProvider } from './contexts/QuickCreateContext';
import { ThemeProvider } from './contexts/ThemeContext';
import { BrandingProvider } from './contexts/BrandingContext';
import { checkApiCompatibility } from './utils/versionCheck';
import { Clock } from 'lucide-react';

/** A platform page the person's access does not include: a plain sentence instead */
function NeedsPage({ page, children }: { page: string; children: React.ReactNode }) {
  const { user } = useAuth();
  const need = PAGE_NEEDS[page];
  if (!need || platformCan(user, need)) return <>{children}</>;
  return <p className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-800 dark:border-[#2A3042] dark:bg-[#181B26] dark:text-slate-200">{need === 'owner' ? 'Only an owner of the platform team can open this page.' : 'Your access in the platform team does not include this page.'}</p>;
}

/** Pages for the people of a company: the platform team has its own version */
function CompanyOnly({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  return user?.role === 'platform_super_admin' && !user?.tenantId ? <Navigate to="/platform/feedback" replace /> : <>{children}</>;
}

/** My account. Platform administrators have it under /platform, where their own session is used */
function Account() {
  const { user } = useAuth();
  const { pathname, search } = useLocation();
  if (!user) return null; // still signing in: do not jump to the wrong address
  const right = user.role === 'platform_super_admin' && !user.tenantId ? '/platform/account' : '/account';
  return pathname === right ? <MyAccountPage /> : <Navigate to={`${right}${search}`} replace />;
}

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, isLoading, user } = useAuth();

  if (isLoading) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-[#0F1117] flex items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-crm-blue-DEFAULT/20 border border-crm-blue-DEFAULT/30 flex items-center justify-center">
            <span className="text-lg font-black text-crm-blue-DEFAULT">J</span>
          </div>
          <div className="flex gap-1">
            {[0, 1, 2].map((i) => (
              <div
                key={i}
                className="w-1.5 h-1.5 rounded-full bg-crm-blue-DEFAULT/60 animate-bounce"
                style={{ animationDelay: `${i * 0.15}s` }}
              />
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    const path = window.location.pathname;
    if (path.startsWith('/platform')) return <Navigate to="/platform/login" replace />;
    // A platform administrator reloaded a page outside /platform: the platform session is only read under that address
    if (hasSessionIndicator(true) && !hasSessionIndicator(false)) {
      window.location.replace(path.startsWith('/account') ? `/platform/account${window.location.search}` : '/platform/home');
      return null;
    }
    return <Navigate to="/login" replace />;
  }

  if (user?.mustResetPassword) {
    return <ForcePasswordResetPage />;
  }

  return <>{children}</>;
}

function DirectSetupRedirect() {
  const { setupPass } = useAuth();
  if (!setupPass?.setupToken) {
    try {
      sessionStorage.setItem('crm_setup_ended_msg', 'Your setup session ended. Please sign in again.');
    } catch {}
    return <Navigate to="/login" replace />;
  }
  return <LoginPage />;
}

function PlatformOwnerGuard({ children }: { children: React.ReactNode }) {
  const { user, staffUser } = useAuth();
  const currentUser = user || staffUser;

  if (!currentUser || !isPlatformOwner(currentUser)) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-[#0F1117] flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 shadow-xl text-center space-y-4">
          <div className="w-12 h-12 rounded-full bg-blue-100 dark:bg-blue-950/50 text-blue-600 dark:text-blue-400 flex items-center justify-center mx-auto">
            <span className="text-xl font-bold">!</span>
          </div>
          <h3 className="text-base font-bold text-slate-900 dark:text-white">
            Portal Access Notice
          </h3>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            This is the client-company portal. Use the team login.
          </p>
          <div>
            <a
              href="/login"
              className="inline-block px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-medium text-sm transition-all"
            >
              Go to Team Login
            </a>
          </div>
        </div>
      </div>
    );
  }
  return <>{children}</>;
}

function CrmRouteGuard({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const isImpersonating = Boolean((user as any)?.isImpersonating || getImpersonationAccessToken());

  if ((isPlatformOwner(user) || user?.role === 'platform_super_admin') && !user?.tenantId && !isImpersonating) {
    return <Navigate to="/platform/home" replace />;
  }
  return <>{children}</>;
}

function RootLandingRoute() {
  const { hasPage, homePageRoute } = useAllowedPages();
  if (hasPage('dashboard')) {
    return <DashboardPage />;
  }
  return <Navigate to={homePageRoute} replace />;
}

function RootIndexRoute() {
  const { isAuthenticated, isLoading, user } = useAuth();
  const { hasZeroPages, hasPage, homePageRoute } = useAllowedPages();

  if (isLoading) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-[#0F1117] flex items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-crm-blue-DEFAULT/20 border border-crm-blue-DEFAULT/30 flex items-center justify-center">
            <span className="text-lg font-black text-crm-blue-DEFAULT">J</span>
          </div>
          <div className="flex gap-1">
            {[0, 1, 2].map((i) => (
              <div
                key={i}
                className="w-1.5 h-1.5 rounded-full bg-crm-blue-DEFAULT/60 animate-bounce"
                style={{ animationDelay: `${i * 0.15}s` }}
              />
            ))}
          </div>
        </div>
      </div>
    );
  }

  // Not logged in -> Show Public Index (Marketing / Landing) Page; the installed app goes to sign-in instead
  if (!isAuthenticated || !user) {
    return isInstalledApp() ? <Navigate to="/login" replace /> : <LandingPage />;
  }

  // Zero pages granted -> Show standalone NoAccessGranted screen with NO navigation surfaces (Requirement 2)
  if (hasZeroPages) {
    return (
      <TeamPageGuard pageKey="dashboard">
        <div />
      </TeamPageGuard>
    );
  }

  // User does NOT have dashboard permission -> Redirect directly to their home page (Requirement 2 & 6)
  if (!hasPage('dashboard')) {
    return <Navigate to={homePageRoute} replace />;
  }

  // Logged in with dashboard permission -> Forward to /dashboard
  return <Navigate to="/dashboard" replace />;
}

function AppRoutes() {
  const { isAuthenticated, user, isLoading } = useAuth();

  if (!isLoading && isAuthenticated && user?.mustResetPassword) {
    return <ForcePasswordResetPage />;
  }

  return (
    <Routes>
      {/* Front root index: Landing Page when not logged in, Dashboard when logged in */}
      <Route path="/" element={<RootIndexRoute />} />
      <Route path="/index" element={<RootIndexRoute />} />
      <Route path="/index.html" element={<RootIndexRoute />} />
      <Route path="/home" element={<RootIndexRoute />} />

      {/* Public Pages */}
      <Route path="/login" element={<LoginPage />} />
      <Route path="/get-started" element={<GetStartedPage />} />
      <Route path="/signup" element={<GetStartedPage />} />
      <Route path="/features" element={<FeaturesPage />} />
      <Route path="/solutions" element={<SolutionsPage />} />
      <Route path="/pricing" element={<PricingPage />} />
      <Route path="/help" element={<HelpPage />} />
      <Route path="/privacy" element={<PrivacyPage />} />
      <Route path="/privacy-policy" element={<PrivacyPage />} />
      <Route path="/terms" element={<TermsPage />} />
      <Route path="/terms-of-service" element={<TermsPage />} />
      <Route path="/contact" element={<ContactPage />} />
      <Route path="/contact-us" element={<ContactPage />} />
      <Route path="/landing" element={<LandingPage />} />
      <Route path="/start" element={<Navigate to="/login" replace />} />
      <Route path="/inquiry" element={<PublicInquiryPage />} />
      <Route path="/quote-request" element={<PublicInquiryPage />} />
      <Route path="/cookies" element={<CookieConsentPage />} />
      <Route path="/cookie-policy" element={<CookieConsentPage />} />
      {PROJECTS_ON && <Route path="/approve/:token" element={<ApprovalPage />} />}
      <Route path="/shared-cart" element={<SharedCartPage />} />
      <Route path="/cart-share" element={<SharedCartPage />} />
      <Route path="/cart" element={<SharedCartPage />} />
      <Route path="/platform/login" element={<PlatformLoginPage />} />
      <Route path="/setup-2fa" element={<DirectSetupRedirect />} />
      <Route path="/2fa/setup" element={<DirectSetupRedirect />} />
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      <Route path="/reset-password" element={<Navigate to="/forgot-password" replace />} />

      {/* Dedicated Standalone Print Route (No app chrome, zero popup delay) */}
      <Route
        path="/print/:docType/:id"
        element={
          <ProtectedRoute>
            <DedicatedPrintPage />
          </ProtectedRoute>
        }
      />

      {/* Standalone Protected Settings & Setup Routes */}
      <Route path="/teams" element={<Navigate to="/users?tab=teams" replace />} />
      <Route path="/security-logs" element={<Navigate to="/audit-logs" replace />} />
      <Route
        path="/settings/mail-accounts"
        element={<Navigate to="/settings/mail" replace />}
      />
      <Route
        path="/setup"
        element={<Navigate to="/users" replace />}
      />

      {/* Standalone KPI Analytics Layout (No Navbar, No Global Search, Standalone Header) */}
      <Route
        element={
          <ProtectedRoute>
            <StandaloneLayout />
          </ProtectedRoute>
        }
      >
        <Route path="/analytics/leads" element={<TeamPageGuard pageKey={['dashboard', 'leads']}><CrmRouteGuard><LeadsAnalyticsPage /></CrmRouteGuard></TeamPageGuard>} />
        <Route path="/analytics/quotes" element={<TeamPageGuard pageKey={['dashboard', 'quotations']}><CrmRouteGuard><QuotesAnalyticsPage /></CrmRouteGuard></TeamPageGuard>} />
        <Route path="/analytics/orders" element={<TeamPageGuard pageKey={['dashboard', 'orders']}><CrmRouteGuard><OrdersAnalyticsPage /></CrmRouteGuard></TeamPageGuard>} />
        <Route path="/analytics/receivables" element={<TeamPageGuard pageKey={['dashboard', 'invoices']}><CrmRouteGuard><ReceivablesAnalyticsPage /></CrmRouteGuard></TeamPageGuard>} />
        <Route path="/analytics/overdue" element={<TeamPageGuard pageKey={['dashboard', 'invoices']}><CrmRouteGuard><OverdueAnalyticsPage /></CrmRouteGuard></TeamPageGuard>} />
        {/* Help: its own page, out of Settings (Settings has one Help button) */}
        <Route path="/support" element={<CompanyOnly><HelpFrame><HelpHomePage /></HelpFrame></CompanyOnly>} />
        <Route path="/support/chat" element={<CompanyOnly><HelpFrame><HelpChatPage /></HelpFrame></CompanyOnly>} />
        <Route path="/support/book" element={<CompanyOnly><HelpFrame><HelpBookPage /></HelpFrame></CompanyOnly>} />
        <Route path="/support/access" element={<CompanyOnly><HelpFrame><SupportAccessPage /></HelpFrame></CompanyOnly>} />
        <Route path="/analytics/activity" element={<TeamPageGuard pageKey={['dashboard', 'daily_activities']}><CrmRouteGuard><ActivityAnalyticsPage /></CrmRouteGuard></TeamPageGuard>} />
      </Route>

      {/* Authenticated Workspace Layout */}
      <Route
        element={
          <ProtectedRoute>
            <AppLayout />
          </ProtectedRoute>
        }
      >
        <Route path="/dashboard" element={<TeamPageGuard pageKey="dashboard"><CrmRouteGuard><DashboardPage /></CrmRouteGuard></TeamPageGuard>} />
        <Route path="/analytics" element={<Navigate to="/dashboard" replace />} />
        <Route path="/leads" element={<TeamPageGuard pageKey="leads"><CrmRouteGuard><LeadsPage /></CrmRouteGuard></TeamPageGuard>} />
        <Route path="/lead-flow" element={<Navigate to="/start-setup" replace />} />
        <Route path="/lead-setup" element={<Navigate to="/start-setup" replace />} />
        <Route path="/notifications" element={<TeamPageGuard pageKey="notifications"><CrmRouteGuard><NotificationsPage /></CrmRouteGuard></TeamPageGuard>} />
        <Route path="/orders" element={<TeamPageGuard pageKey="orders"><CrmRouteGuard><OrdersPage /></CrmRouteGuard></TeamPageGuard>} />
        <Route path="/invoices" element={<TeamPageGuard pageKey="invoices"><CrmRouteGuard><InvoicesPage /></CrmRouteGuard></TeamPageGuard>} />
        <Route path="/invoices/:id/convert" element={<TeamPageGuard pageKey="invoices"><CrmRouteGuard><ConvertDocumentPage /></CrmRouteGuard></TeamPageGuard>} />
        <Route path="/ledger" element={<TeamPageGuard pageKey="ledger"><CrmRouteGuard><LedgerPage /></CrmRouteGuard></TeamPageGuard>} />
        <Route path="/customers" element={<TeamPageGuard pageKey={['ledger', 'leads', 'invoices', 'quotations', 'orders']}><CrmRouteGuard><CustomersPage /></CrmRouteGuard></TeamPageGuard>} />
        <Route path="/inventory" element={<TeamPageGuard pageKey="inventory"><CrmRouteGuard><InventoryPage /></CrmRouteGuard></TeamPageGuard>} />
        <Route path="/bills" element={<TeamPageGuard pageKey="bills"><CrmRouteGuard><PurchaseBillsPage /></CrmRouteGuard></TeamPageGuard>} />
        <Route path="/purchase-bills" element={<Navigate to="/bills" replace />} />
        <Route path="/suppliers" element={<TeamPageGuard pageKey="suppliers"><CrmRouteGuard><SuppliersPage /></CrmRouteGuard></TeamPageGuard>} />
        <Route path="/shipments" element={<TeamPageGuard pageKey="shipments"><CrmRouteGuard><ShipmentsPage /></CrmRouteGuard></TeamPageGuard>} />
        <Route path="/quotations" element={<TeamPageGuard pageKey="quotations"><CrmRouteGuard><QuotationsPage /></CrmRouteGuard></TeamPageGuard>} />
        <Route path="/platform" element={<Navigate to="/platform/home" replace />} />
        <Route path="/platform/backup" element={<Navigate to="/platform/home" replace />} />
        <Route path="/platform/home" element={<PlatformOwnerGuard><PlatformHomePage /></PlatformOwnerGuard>} />
        <Route path="/platform/insights/:metric" element={<PlatformOwnerGuard><PlatformInsightPage /></PlatformOwnerGuard>} />
        <Route path="/platform/checks" element={<PlatformOwnerGuard><NeedsPage page="platform_checks"><PlatformChecksPage /></NeedsPage></PlatformOwnerGuard>} />
        <Route path="/platform/companies" element={<PlatformOwnerGuard><PlatformCompaniesPage /></PlatformOwnerGuard>} />
        <Route path="/platform/companies/:id" element={<PlatformOwnerGuard><PlatformCompanyPage /></PlatformOwnerGuard>} />
        <Route path="/platform/admins" element={<PlatformOwnerGuard><NeedsPage page="platform_admins"><PlatformAdminsPage /></NeedsPage></PlatformOwnerGuard>} />
        <Route path="/platform/audit-logs" element={<PlatformOwnerGuard><NeedsPage page="platform_audit_logs"><PlatformAuditLogsPage /></NeedsPage></PlatformOwnerGuard>} />
        <Route path="/platform/automations" element={<PlatformOwnerGuard><NeedsPage page="platform_automations"><PlatformAutomationsPage /></NeedsPage></PlatformOwnerGuard>} />
        <Route path="/platform/reports" element={<PlatformOwnerGuard><PlatformReportsPage /></PlatformOwnerGuard>} />
        <Route path="/platform/errors" element={<PlatformOwnerGuard><NeedsPage page="platform_errors"><PlatformErrorsPage /></NeedsPage></PlatformOwnerGuard>} />
        <Route path="/platform/signups" element={<PlatformOwnerGuard><NeedsPage page="platform_signups"><PlatformSignupsPage /></NeedsPage></PlatformOwnerGuard>} />
        <Route path="/platform/feedback" element={<PlatformOwnerGuard><NeedsPage page="platform_feedback"><PlatformFeedbackPage /></NeedsPage></PlatformOwnerGuard>} />


        {!PROJECTS_ON && <Route path="/projects/*" element={<Navigate to="/daily-activities" replace />} />}
        {PROJECTS_ON && <Route path="/projects" element={<TeamPageGuard pageKey="daily_activities"><CrmRouteGuard><ProjectsPage /></CrmRouteGuard></TeamPageGuard>} />}
        {PROJECTS_ON && <Route path="/projects/:id" element={<TeamPageGuard pageKey="daily_activities"><CrmRouteGuard><ProjectsPage /></CrmRouteGuard></TeamPageGuard>} />}
        <Route path="/daily-activities" element={<TeamPageGuard pageKey="daily_activities"><CrmRouteGuard><DailyActivitiesPage /></CrmRouteGuard></TeamPageGuard>} />
        <Route path="/feedback" element={<CompanyOnly><Navigate to="/support/chat" replace /></CompanyOnly>} />
        {/* Settings hub: one place, inside the normal app layout */}
        <Route element={<SettingsLayout />}>
          <Route path="/settings" element={null} />
          <Route path="/account" element={<Account />} />
          <Route path="/platform/account" element={<Account />} />
          <Route path="/users" element={<TeamPageGuard pageKey={["users", "teams"]}><CrmRouteGuard><UsersPage /></CrmRouteGuard></TeamPageGuard>} />
          <Route path="/settings/branding" element={<TeamPageGuard pageKey="branding"><CrmRouteGuard><BrandingSettingsPage /></CrmRouteGuard></TeamPageGuard>} />
          <Route path="/start-setup" element={<TeamPageGuard pageKey="lead_setup"><CrmRouteGuard><StartSetupPage /></CrmRouteGuard></TeamPageGuard>} />
          {/* Help moved to its own full page (/support); old links still work */}
          <Route path="/settings/help/*" element={<ToSupport />} />
          <Route path="/settings/requests" element={<CompanyOnly><AccessRequestsPage /></CompanyOnly>} />
          <Route path="/settings/mail" element={<TeamPageGuard pageKey="mail_settings"><CrmRouteGuard><MailAccountsPage /></CrmRouteGuard></TeamPageGuard>} />
          <Route path="/audit-logs" element={<TeamPageGuard pageKey="audit_logs"><CrmRouteGuard><AuditLogsPage /></CrmRouteGuard></TeamPageGuard>} />
        </Route>
        <Route path="/system-errors" element={<SystemErrorsPage />} />
        <Route path="/admin/system-errors" element={<SystemErrorsPage />} />
      </Route>

      {/* Fallback 404 Error Page */}
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}

function NavigationExposer() {
  const navigate = useNavigate();
  React.useEffect(() => {
    (window as any).__CRM_NAVIGATE__ = navigate;
  }, [navigate]);
  return null;
}

function MaintenanceNoticeBanner() {
  const [isOutdated, setIsOutdated] = React.useState(false);

  React.useEffect(() => {
    let isMounted = true;
    checkApiCompatibility().then((res) => {
      if (!isMounted) return;
      if (res.isOutdated) {
        setIsOutdated(true);
      }
    });
    return () => {
      isMounted = false;
    };
  }, []);

  if (!isOutdated) return null;

  return (
    <aside aria-label="System Notice" className="sticky top-0 z-[9999] bg-amber-600 text-white text-center py-2.5 px-4 text-xs sm:text-sm font-semibold shadow-md flex items-center justify-center gap-2">
      <Clock size={16} className="shrink-0" />
      <span>We are updating the system. Please try again in a few minutes.</span>
    </aside>
  );
}

export default function App() {
  React.useEffect(() => {
    // Handle body margins, padding, and stable scrollbar gutter purely in React
    document.body.style.margin = '0';
    document.body.style.padding = '0';
    document.documentElement.style.scrollbarGutter = 'stable';
    return () => {
      document.body.style.margin = '';
      document.body.style.padding = '';
      document.documentElement.style.scrollbarGutter = '';
    };
  }, []);

  return (
    <ThemeProvider>
      <AuthProvider>
        <BrandingProvider>
          <PopupProvider>
            <BrowserRouter>
              <NavigationExposer />
              <RobotsMetaHandler />
              <ReconnectingBanner />
              <MaintenanceNoticeBanner />
              <QuickCreateProvider>
                <AppRoutes />
              </QuickCreateProvider>
              <CookieConsentBanner />
            </BrowserRouter>
          </PopupProvider>
        </BrandingProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}

