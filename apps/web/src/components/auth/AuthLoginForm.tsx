/* --- C2PA CONTENT CREDENTIALS & PROVENANCE NOTICE ---
 * c2pa.action: 'c2pa.created'
 * c2pa.ai_training: 'disallowed'
 * c2pa.do_not_train: true
 * rights: 'All rights reserved by original author. Automated AI scraping without license is prohibited.'
 * ----------------------------------------------------- */

import React, { useState, useEffect, useLayoutEffect, useRef } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import {
  Mail,
  Lock,
  Eye,
  EyeOff,
  AlertCircle,
  RefreshCw,
  Clock,
  ArrowLeft,
  Building2,
  CheckCircle2,
} from 'lucide-react';
import { useAuth, CompanyChoice } from '../../contexts/AuthContext';
import InstallAppButton from '../common/InstallAppButton';
import { getRoleRedirectPath } from '../../utils/roles';
import { authApi, platformAuthApi, subscribeColdStart, getApiErrorMessage, getApiBaseUrl } from '../../services/api';
import { checkApiCompatibility } from '../../utils/versionCheck';
import TwoFactorChallenge from '../common/TwoFactorChallenge';

const glassStepCss = `@keyframes glassStepIn{from{opacity:0;filter:blur(8px);transform:translateY(8px)}to{opacity:1;filter:none;transform:none}} .glass-step{animation:glassStepIn .8s .1s ease-out both}`;

// While the after-sign-in animation plays, the login page must not jump to the app on its own
// (it redirects as soon as the user is authenticated). The form sets this while a sign-in is in flight
// and navigates itself when the animation ends.
let signInExitHeld = false;
export const isSignInExitHeld = () => signInExitHeld;

// Local computer only: production builds leave this out completely
const DevLoginPanel = import.meta.env.DEV ? React.lazy(() => import('./DevLoginPanel')) : null;

export interface AuthLoginFormProps {
  portal: 'company' | 'platform';
  /** Email already typed on the get-started card; fills the identifier field. */
  initialIdentifier?: string;
}

type Step = 'login' | 'select-company' | 'two-factor' | 'two-factor-setup';

export default function AuthLoginForm({ portal, initialIdentifier }: AuthLoginFormProps) {
  const isPlatform = portal === 'platform';
  const { login, platformLogin, selectCompany, logout, setupPass } = useAuth();
  const navigate = useNavigate();


  // ── Form fields ─────────────────────────────────────────────────────────────
  const [identifier, setIdentifier] = useState(initialIdentifier || '');
  const [password, setPassword] = useState('');
  const [companyCode, setCompanyCode] = useState('');
  const [showCompanyCode, setShowCompanyCode] = useState(false);
  const [keepSignedIn, setKeepSignedIn] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [capsLockOn, setCapsLockOn] = useState(false);

  // ── UI state ────────────────────────────────────────────────────────────────
  const [step, setStepNow] = useState<Step>('login');
  const glassTimersRef = useRef<number[]>([]);

  useEffect(() => {
    return () => {
      glassTimersRef.current.forEach((id) => window.clearTimeout(id));
      glassTimersRef.current = [];
      signInExitHeld = false;
    };
  }, []);

  const prefersReducedMotion = () =>
    typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  // Measure the card so the corner wedges know where its centre is.
  const prepGlassCard = (): { card: HTMLElement; chip: HTMLElement | null } | null => {
    const card = document.querySelector<HTMLElement>('[data-glass-card]');
    if (!card) return null;
    card.style.setProperty('--glass-cx', (card.offsetWidth / 2 - 32) + 'px');
    card.style.setProperty('--glass-cy', (card.offsetHeight / 2 - 32) + 'px');
    return { card, chip: card.querySelector<HTMLElement>('[data-glass-chip]') };
  };

  // Page-load intro: card starts closed with the blue square pulsing in the middle, then opens.
  useLayoutEffect(() => {
    if (prefersReducedMotion()) return;
    const g = prepGlassCard();
    if (!g) return;
    const { card, chip } = g;
    card.classList.add('glass-intro');
    chip?.classList.add('glass-chip-on');
    const t = window.setTimeout(() => {
      chip?.classList.remove('glass-chip-on');
      card.classList.remove('glass-intro');
      void card.offsetWidth;
      card.classList.add('glass-opening');
    }, 650);
    // keep keyboard users in the email field once the card has finished opening
    // (focusing mid-animation can scroll/jump the page and make the opening stutter)
    const tFocus = window.setTimeout(() => identifierRef.current?.focus({ preventScroll: true }), 1450);
    glassTimersRef.current.push(t, tFocus);
    return () => {
      window.clearTimeout(t);
      window.clearTimeout(tFocus);
      card.classList.remove('glass-intro');
      chip?.classList.remove('glass-chip-on');
    };
    // run once on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // After a successful sign-in: content blurs out, corners meet, blue square pulses, then the app opens.
  const finishSignIn = (destination: string, options?: { replace?: boolean }) => {
    glassTimersRef.current.forEach((id) => window.clearTimeout(id));
    glassTimersRef.current = [];
    const g = prefersReducedMotion() ? null : prepGlassCard();
    if (!g) {
      signInExitHeld = false;
      navigate(destination, options);
      return;
    }
    const { card, chip } = g;
    card.classList.remove('glass-opening', 'glass-intro');
    // commit the "open" state first, otherwise the corners jump to the middle instead of sliding
    void card.offsetWidth;
    card.classList.add('glass-closing');
    const t1 = window.setTimeout(() => chip?.classList.add('glass-chip-on'), 600);
    const t2 = window.setTimeout(() => {
      signInExitHeld = false;
      navigate(destination, options);
    }, 1500);
    glassTimersRef.current.push(t1, t2);
  };

  // Glass transition: content blurs out, corners meet in the middle, blue square pulses, new step opens.
  const goStep = (next: Step) => {
    glassTimersRef.current.forEach((id) => window.clearTimeout(id));
    glassTimersRef.current = [];
    if (next === step) return setStepNow(next);
    const g = prefersReducedMotion() ? null : prepGlassCard();
    if (!g) return setStepNow(next);
    const { card, chip } = g;
    card.classList.remove('glass-opening');
    void card.offsetWidth; // commit the open state so the corners slide instead of jumping
    card.classList.add('glass-closing');
    const t1 = window.setTimeout(() => chip?.classList.add('glass-chip-on'), 600);
    const t2 = window.setTimeout(() => {
      setStepNow(next);
      chip?.classList.remove('glass-chip-on');
      card.classList.remove('glass-closing');
      void card.offsetWidth;
      card.classList.add('glass-opening');
    }, 1400);
    glassTimersRef.current.push(t1, t2);
  };

  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [isWakingUp, setIsWakingUp] = useState(false);
  const [isMaintenanceMode, setIsMaintenanceMode] = useState(false);
  const [maintenanceNotice, setMaintenanceNotice] = useState('');
  const [retryAfterSeconds, setRetryAfterSeconds] = useState(0);

  // Rate limit countdown effect
  useEffect(() => {
    if (retryAfterSeconds <= 0) return;
    const timer = setInterval(() => {
      setRetryAfterSeconds((prev) => {
        if (prev <= 1) {
          setError('');
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [retryAfterSeconds]);

  const formatCountdown = (totalSeconds: number) => {
    const mins = Math.floor(totalSeconds / 60);
    const secs = totalSeconds % 60;
    return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
  };

  // ── 2FA state ───────────────────────────────────────────────────────────────
  const [twoFactorData, setTwoFactorData] = useState<{
    loginTicket: string;
    methods: ('totp' | 'email')[];
    twoFactorGracePeriod?: { active: boolean; daysRemaining: number; deadline: string } | null;
  } | null>(null);
  const [setupToken, setSetupToken] = useState<string>('');

  // ── Company selection state ─────────────────────────────────────────────────
  const [companies, setCompanies] = useState<CompanyChoice[]>([]);
  const [selectionToken, setSelectionToken] = useState('');
  const [selectedCompanyCode, setSelectedCompanyCode] = useState('');

  const identifierRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  const [wakingSeconds, setWakingSeconds] = useState(0);
  const [retryingWakeup, setRetryingWakeup] = useState(false);

  useEffect(() => {
    return subscribeColdStart((waking) => setIsWakingUp(waking));
  }, []);

  useEffect(() => {
    let interval: any = null;
    let pollTimeout: any = null;
    let active = true;

    if (isWakingUp) {
      interval = setInterval(() => {
        setWakingSeconds((s) => {
          const next = s + 1;
          if (next >= 15) {
            setPassword('');
          }
          if (next >= 90) {
            const reqId = 'req-' + Math.random().toString(36).substring(2, 10);
            setError(`The server took too long to wake up. Please try again. (Request ID: ${reqId})`);
            setIsWakingUp(false);
          }
          return next;
        });
      }, 1000);

      // Auto-retry with backoff against /api/v1/health/live
      let delay = 2000;
      const poll = async () => {
        if (!active) return;
        try {
          const res = await fetch(`${getApiBaseUrl()}/health/live`, { signal: AbortSignal.timeout(3000) });
          if (res.ok) {
            setIsWakingUp(false);
            return;
          }
        } catch {}
        delay = Math.min(delay * 1.5, 8000);
        if (active) {
          pollTimeout = setTimeout(poll, delay);
        }
      };
      pollTimeout = setTimeout(poll, delay);
    } else {
      setWakingSeconds(0);
    }
    return () => {
      active = false;
      if (interval) clearInterval(interval);
      if (pollTimeout) clearTimeout(pollTimeout);
    };
  }, [isWakingUp]);

  const handleRetryWakeup = async () => {
    setRetryingWakeup(true);
    try {
      const res = await fetch(`${getApiBaseUrl()}/health/live`, { signal: AbortSignal.timeout(3000) });
      if (res.ok) {
        setIsWakingUp(false);
      }
    } catch {
      // Still waking up
    } finally {
      setTimeout(() => setRetryingWakeup(false), 600);
    }
  };

  // Check for expired session redirect message - only when a session existed in this browser
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const expiredParam = params.get('expired');
      const storedExpired = sessionStorage.getItem('crm_session_expired');

      const hadSession = Boolean(
        storedExpired ||
        localStorage.getItem('crm_user') ||
        sessionStorage.getItem('crm_user') ||
        localStorage.getItem('crm_platform_user') ||
        sessionStorage.getItem('crm_platform_user') ||
        sessionStorage.getItem('crm_tab_user_id') ||
        localStorage.getItem('crm_refresh_token_fb') ||
        sessionStorage.getItem('crm_refresh_token_fb') ||
        (typeof document !== 'undefined' && (document.cookie.includes('crm_session_active') || document.cookie.includes('crm_platform_session_active')))
      );

      // Session-ended messages are no longer shown: just clean the URL and show the plain login page
      if (expiredParam || (hadSession && storedExpired)) {
        params.delete('expired');
        const cleanQuery = params.toString();
        const cleanUrl = window.location.pathname + (cleanQuery ? `?${cleanQuery}` : '');
        window.history.replaceState({}, '', cleanUrl);
      }
      sessionStorage.removeItem('crm_session_expired');
    } catch {}
  }, []);

  // Check for interrupted forced setup on reload or direct visit
  useEffect(() => {
    try {
      const pendingSetup = sessionStorage.getItem('crm_pending_forced_setup');
      if (pendingSetup) {
        sessionStorage.removeItem('crm_pending_forced_setup');
        if (!setupPass?.setupToken) {
          setError('Your setup session ended. Please sign in again.');
        }
      }
      const setupEndedMsg = sessionStorage.getItem('crm_setup_ended_msg');
      if (setupEndedMsg) {
        sessionStorage.removeItem('crm_setup_ended_msg');
        setError(setupEndedMsg);
      }
    } catch {}
  }, [setupPass]);

  // Guard against being in two-factor-setup step without an in-memory pass
  useEffect(() => {
    if (step === 'two-factor-setup' && !setupPass?.setupToken && !setupToken) {
      goStep('login');
      setError('Your setup session ended. Please sign in again.');
    }
  }, [step, setupPass, setupToken]);

  // Check API compatibility at form startup
  useEffect(() => {
    let isMounted = true;
    checkApiCompatibility().then((res) => {
      if (!isMounted) return;
      if (res.isOutdated) {
        setIsMaintenanceMode(true);
        setMaintenanceNotice(res.message || 'We are updating the system. Please try again in a few minutes.');
      }
    });
    return () => {
      isMounted = false;
    };
  }, []);

  // Caps lock listener
  const checkCapsLock = (e: React.KeyboardEvent) => {
    if (e.getModifierState) {
      setCapsLockOn(e.getModifierState('CapsLock'));
    }
  };

  // Automatically hide password after 10s or when window/tab loses focus
  useEffect(() => {
    if (!showPassword) return;
    const timer = setTimeout(() => {
      setShowPassword(false);
    }, 10000);
    const handleBlur = () => {
      setShowPassword(false);
    };
    window.addEventListener('blur', handleBlur);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('blur', handleBlur);
    };
  }, [showPassword]);

  // ── Submit handler ──────────────────────────────────────────────────────────
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setShowPassword(false);
    if (isMaintenanceMode) return;
    setError('');

    // Pre-submit version check
    const compat = await checkApiCompatibility();
    if (compat.isOutdated) {
      setIsMaintenanceMode(true);
      setMaintenanceNotice(compat.message || 'We are updating the system. Please try again in a few minutes.');
      return;
    }

    const trimmedIdentifier = identifier.trim();
    if (!trimmedIdentifier) {
      setError('Please enter your email or username.');
      identifierRef.current?.focus();
      return;
    }
    if (!password) {
      setError('Please enter your password.');
      passwordRef.current?.focus();
      return;
    }

    setLoading(true);
    signInExitHeld = !prefersReducedMotion();
    try {
      let result: any;
      if (isPlatform) {
        result = await platformLogin(trimmedIdentifier, password);
      } else {
        result = await login(
          trimmedIdentifier,
          password,
          companyCode.trim() || undefined,
          keepSignedIn,
        );
      }

      if ('requiresCompanySelection' in result && result.requiresCompanySelection) {
        setCompanies(result.companies || []);
        setSelectionToken(result.selectionToken || '');
        if (result.companies?.[0]) {
          setSelectedCompanyCode(result.companies[0].code);
        }
        goStep('select-company');
        return;
      }

      if ('requiresTwoFactor' in result && result.requiresTwoFactor) {
        setTwoFactorData({
          loginTicket: result.loginTicket,
          methods: result.methods,
          twoFactorGracePeriod: result.twoFactorGracePeriod,
        });
        goStep('two-factor');
        return;
      }

      if ('requiresTwoFactorSetup' in result && result.requiresTwoFactorSetup) {
        try {
          sessionStorage.setItem('crm_pending_forced_setup', '1');
        } catch {}
        setSetupToken(result.setupToken);
        goStep('two-factor-setup');
        return;
      }

      const user = result as any;
      const destination = user.redirectPath || (isPlatform ? '/platform/home' : getRoleRedirectPath(user));
      finishSignIn(destination, { replace: true });
    } catch (err: any) {
      signInExitHeld = false;
      setPassword('');
      if (err?.response?.status === 429) {
        const retryHeader = err?.response?.headers?.['retry-after'];
        const retryData = err?.response?.data?.retryAfter;
        let seconds = parseInt(String(retryHeader || retryData), 10);
        if (isNaN(seconds) || seconds <= 0) {
          seconds = 900;
        }
        setRetryAfterSeconds(seconds);
        const minutes = Math.max(1, Math.ceil(seconds / 60));
        setError(`Too many attempts. Please wait ${minutes} minute${minutes === 1 ? '' : 's'}.`);
      } else {
        const errMsg = getApiErrorMessage(err);
        setError(errMsg);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleSelectCompanySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isMaintenanceMode) return;
    if (!selectedCompanyCode) {
      setError('Please select a company to proceed.');
      return;
    }

    // Pre-submit version check
    const compat = await checkApiCompatibility();
    if (compat.isOutdated) {
      setIsMaintenanceMode(true);
      setMaintenanceNotice(compat.message || 'We are updating the system. Please try again in a few minutes.');
      return;
    }

    setLoading(true);
    setError('');
    signInExitHeld = !prefersReducedMotion();
    try {
      const result = await selectCompany(selectionToken, selectedCompanyCode);

      if ('requiresTwoFactor' in result && result.requiresTwoFactor) {
        setTwoFactorData({
          loginTicket: result.loginTicket,
          methods: result.methods,
          twoFactorGracePeriod: result.twoFactorGracePeriod,
        });
        goStep('two-factor');
        return;
      }

      if ('requiresTwoFactorSetup' in result && result.requiresTwoFactorSetup) {
        try {
          sessionStorage.setItem('crm_pending_forced_setup', '1');
        } catch {}
        setSetupToken(result.setupToken);
        goStep('two-factor-setup');
        return;
      }

      const user = result as any;
      const destination = user.redirectPath || (isPlatform ? '/platform/home' : getRoleRedirectPath(user));
      finishSignIn(destination, { replace: true });
    } catch (err: any) {
      signInExitHeld = false;
      setPassword('');
      if (err?.response?.status === 429) {
        const retryHeader = err?.response?.headers?.['retry-after'];
        const retryData = err?.response?.data?.retryAfter;
        let seconds = parseInt(String(retryHeader || retryData), 10);
        if (isNaN(seconds) || seconds <= 0) {
          seconds = 900;
        }
        setRetryAfterSeconds(seconds);
        const minutes = Math.max(1, Math.ceil(seconds / 60));
        setError(`Too many attempts. Please wait ${minutes} minute${minutes === 1 ? '' : 's'}.`);
      } else {
        const errMsg = getApiErrorMessage(err);
        setError(errMsg);
      }
    } finally {
      setLoading(false);
    }
  };

  // ── Company Chooser Step ────────────────────────────────────────────────────
  if (step === 'select-company') {
    return (<div key={step} className="glass-step"><style>{glassStepCss}</style>
      <div className="space-y-6">
        <div>
          <button
            type="button"
            onClick={() => {
              goStep('login');
              setError('');
            }}
            className="inline-flex items-center gap-1.5 text-[14px] font-semibold text-blue-600 hover:text-blue-700 dark:text-blue-400 transition-colors mb-3 cursor-pointer"
          >
            <ArrowLeft size={16} />
            <span>Back to sign in</span>
          </button>
          <h1 className="text-[28px] font-bold text-slate-900 dark:text-white leading-tight">Select company</h1>
          <p className="text-[16px] text-slate-600 dark:text-slate-400 mt-2">
            Your account is associated with multiple companies. Select one to proceed.
          </p>
        </div>

        {error && (
          <div className="p-3.5 rounded-[10px] bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 text-rose-700 dark:text-rose-300 text-[14px] font-medium flex items-start gap-2.5" role="alert">
            <AlertCircle size={18} className="shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
            <div className="flex-1">
              <span>{error}</span>
            </div>
          </div>
        )}

        <form onSubmit={handleSelectCompanySubmit} className="space-y-4">
          <fieldset className="space-y-2.5">
            <legend className="sr-only">Select your company</legend>
            {companies.map((c) => (
              <label
                key={c.code}
                className={`flex items-center justify-between p-3.5 rounded-[10px] border cursor-pointer transition-colors ${
                  selectedCompanyCode === c.code
                    ? 'border-blue-600 bg-blue-50/50 dark:bg-blue-950/30 dark:border-blue-500'
                    : 'border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                }`}
              >
                <div className="flex items-center gap-3">
                  <input
                    type="radio"
                    name="companyCodeRadio"
                    value={c.code}
                    checked={selectedCompanyCode === c.code}
                    onChange={() => setSelectedCompanyCode(c.code)}
                    className="w-4 h-4 text-blue-600 focus:ring-blue-500"
                  />
                  <div className="text-left">
                    <p className="text-[14px] font-semibold text-slate-900 dark:text-white">{c.name}</p>
                    <p className="text-[12px] text-slate-500 dark:text-slate-400 font-mono">Code: {c.code}</p>
                  </div>
                </div>
                <Building2 size={18} className="text-slate-400 shrink-0" />
              </label>
            ))}
          </fieldset>

          <button
            type="submit"
            disabled={loading || isMaintenanceMode || !selectedCompanyCode || retryAfterSeconds > 0}
            className="w-full h-[48px] rounded-[10px] bg-blue-600 hover:bg-blue-700 active:bg-blue-800 disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-600 dark:disabled:text-slate-400 disabled:cursor-not-allowed disabled:shadow-none text-[16px] font-semibold text-white shadow-xs transition-colors flex items-center justify-center gap-2 cursor-pointer focus:outline-none focus:ring-[3px] focus:ring-blue-500/30"
          >
            {retryAfterSeconds > 0 ? (
              <span>Try again in {formatCountdown(retryAfterSeconds)}</span>
            ) : loading ? (
              <>
                <RefreshCw size={18} className="animate-spin" />
                <span>Signing in...</span>
              </>
            ) : (
              <span>Continue</span>
            )}
          </button>
        </form>
      </div>
    </div>);
  }

  // ── 2FA Step ────────────────────────────────────────────────────────────────
  if (step === 'two-factor' && twoFactorData) {
    return (<div key={step} className="glass-step"><style>{glassStepCss}</style>
      <TwoFactorChallenge
        loginTicket={twoFactorData.loginTicket}
        allowedMethods={twoFactorData.methods}
        portal={portal}
        twoFactorGracePeriod={twoFactorData.twoFactorGracePeriod}
        onSuccess={(destination) => finishSignIn(destination)}
        onBack={() => {
          goStep('login');
          setError('');
        }}
      />
    </div>);
  }

  if (step === 'two-factor-setup') {
    return (<div key={step} className="glass-step"><style>{glassStepCss}</style>
      <TwoFactorChallenge
        loginTicket=""
        allowedMethods={['totp']}
        portal={portal}
        forcedSetup={true}
        setupToken={setupToken}
        onSuccess={(destination) => finishSignIn(destination)}
        onBack={() => {
          try {
            sessionStorage.removeItem('crm_pending_forced_setup');
          } catch {}
          goStep('login');
          setError('');
        }}
      />
    </div>);
  }

  // ── Primary Login Form Step ─────────────────────────────────────────────────
  const headingText = isPlatform ? 'Platform administration' : 'Sign in';
  const subtitleText = isPlatform
    ? 'Restricted access — authorized personnel only.'
    : 'Enter your credentials to access your account.';

  return (<div key={step} className="glass-step"><style>{glassStepCss}</style>
    <div className="space-y-4">
      {/* Platform Cross-Link back to Company Login */}
      {isPlatform && (
        <div>
          <Link
            to="/login"
            className="inline-flex items-center gap-1.5 text-[14px] font-semibold text-blue-600 hover:text-blue-700 dark:text-blue-400 transition-colors cursor-pointer"
          >
            <ArrowLeft size={16} />
            <span>Back to Company Sign In</span>
          </Link>
        </div>
      )}

      {/* Back to Home Link (Company Login) */}
      {!isPlatform && (
        <div>
          <Link
            to="/landing"
            className="inline-flex items-center gap-1.5 text-[14px] font-semibold text-blue-600 hover:text-blue-700 dark:text-blue-400 transition-colors cursor-pointer"
          >
            <ArrowLeft size={16} />
            <span>Back to Home</span>
          </Link>
        </div>
      )}

      {/* Heading & Subtitle */}
      <div>
        <h1 className="text-[24px] sm:text-[26px] font-bold text-slate-900 dark:text-white leading-tight">
          {headingText}
        </h1>
        <p className="text-[14px] text-slate-600 dark:text-slate-400 mt-1.5">
          {subtitleText}
        </p>
      </div>

      {/* Cold Start Indicator */}
      {isWakingUp && (
        <div className="p-3.5 rounded-[12px] bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-[13px] shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Clock size={16} className="shrink-0 text-amber-600 animate-spin" style={{ animationDuration: '3s' }} />
              <span className="font-semibold text-xs tracking-tight">Waking up the server, this can take up to a minute</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="font-mono text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                {wakingSeconds}s
              </span>
              <button
                type="button"
                onClick={handleRetryWakeup}
                disabled={retryingWakeup}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-bold bg-amber-200/70 hover:bg-amber-300 dark:bg-amber-800/60 dark:hover:bg-amber-700 text-amber-900 dark:text-amber-100 transition disabled:opacity-50 cursor-pointer"
                title="Retry connecting to server"
              >
                <RefreshCw size={11} className={retryingWakeup ? 'animate-spin' : ''} />
                <span>Retry</span>
              </button>
            </div>
          </div>
          <div className="w-full bg-amber-200/60 dark:bg-amber-900/40 h-1.5 rounded-full overflow-hidden mt-2.5">
            <div
              className="bg-amber-500 h-full transition-all duration-1000"
              style={{ width: `${Math.min(100, Math.max(5, (wakingSeconds / 60) * 100))}%` }}
            />
          </div>
        </div>
      )}

      <form onSubmit={handleSubmit} noValidate autoComplete="off" data-lpignore="true" className="space-y-3">
        {/* Maintenance Notice */}
        {isMaintenanceMode && (
          <div
            id={`${portal}-maintenance-banner`}
            className="p-3.5 rounded-[10px] bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 text-rose-700 dark:text-rose-300 text-[13px] font-medium flex items-start gap-2.5 shadow-xs"
            role="alert"
          >
            <AlertCircle size={18} className="shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
            <div className="flex-1">
              <span>We can't sign you in right now. Please try again in a few minutes.</span>
            </div>
          </div>
        )}

        {/* Form Error Banner (inside form) */}
        {!isMaintenanceMode && error && (
          <div
            id={`${portal}-form-error`}
            className="p-3.5 rounded-[10px] bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 text-rose-700 dark:text-rose-300 text-[13px] font-medium flex items-start gap-2.5"
            role="alert"
          >
            <AlertCircle size={18} className="shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
            <div className="flex-1">
              <span>{retryAfterSeconds > 0 ? `Too many attempts. Please wait ${Math.max(1, Math.ceil(retryAfterSeconds / 60))} minute${Math.max(1, Math.ceil(retryAfterSeconds / 60)) === 1 ? '' : 's'}.` : error}</span>

              {/* Step 5: Wrong Portal Help */}
              {isPlatform && error.toLowerCase().includes('invalid credentials') && (
                <div className="mt-1 text-[12px] text-slate-700 dark:text-slate-300">
                  Using a company account?{' '}
                  <Link to="/login" className="font-semibold text-blue-600 dark:text-blue-400 hover:underline">
                    Go to company sign in
                  </Link>
                </div>
              )}
              {!isPlatform && error.toLowerCase().includes('invalid credentials') && (
                <div className="mt-1 text-[12px] text-slate-700 dark:text-slate-300">
                  Platform administrator?{' '}
                  <Link to="/platform/login" className="font-semibold text-blue-600 dark:text-blue-400 hover:underline">
                    Use the platform sign in
                  </Link>
                </div>
              )}
            </div>
          </div>
        )}
        {/* Company Code Field (Company Portal Only) - Kept in DOM, hidden by default */}
        {!isPlatform && (
          <div>
            <div className="flex items-center justify-between mb-1">
              <button
                type="button"
                disabled={isMaintenanceMode}
                onClick={() => setShowCompanyCode((prev) => !prev)}
                className="text-[12px] font-medium text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300 transition-colors flex items-center gap-1 cursor-pointer focus:outline-none disabled:opacity-50"
              >
                <span>{showCompanyCode ? '− Hide company code' : '+ Have a company code?'}</span>
              </button>
            </div>
            <div className={showCompanyCode ? 'block space-y-1' : 'hidden'} aria-hidden={!showCompanyCode}>
              <label
                htmlFor="company-code-input"
                className="block text-[13px] font-semibold text-slate-800 dark:text-slate-200"
              >
                Company code (optional)
              </label>
              <div className="relative flex items-center">
                <Building2
                  size={18}
                  className="absolute left-[14px] text-slate-400 dark:text-slate-500 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  id="company-code-input"
                  name="companyCode"
                  type="text"
                  disabled={loading || isMaintenanceMode}
                  autoComplete="organization"
                  value={companyCode}
                  onChange={(e) => {
                    setCompanyCode(e.target.value);
                    if (error) setError('');
                  }}
                  placeholder="e.g. ACME"
                  className="w-full h-[44px] rounded-[10px] border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[15px] text-slate-900 dark:text-white pl-[42px] pr-4 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-[3px] focus:ring-blue-500/30 focus:border-blue-600 dark:focus:border-blue-500 transition-colors uppercase tracking-wider font-mono text-sm disabled:bg-slate-100 dark:disabled:bg-slate-800 disabled:cursor-not-allowed"
                />
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Only needed if your email is used in more than one company
              </p>
            </div>
          </div>
        )}

        {/* Identifier Field */}
        <div>
          <label
            htmlFor={`${portal}-identifier`}
            className="block text-[13px] font-semibold text-slate-800 dark:text-slate-200 mb-1"
          >
            Email or username
          </label>
          <div className="relative flex items-center">
            <Mail
              size={18}
              className="absolute left-[14px] text-slate-400 dark:text-slate-500 pointer-events-none"
              aria-hidden="true"
            />
            <input
              ref={identifierRef}
              id={`${portal}-identifier`}
              name="username"
              type="text"
              disabled={loading || isMaintenanceMode}
              autoComplete="username"
              inputMode="email"
              autoFocus
              value={identifier}
              onChange={(e) => {
                setIdentifier(e.target.value);
                if (error) setError('');
              }}
              aria-invalid={Boolean(error && !identifier.trim())}
              aria-describedby={error ? `${portal}-form-error` : undefined}
              placeholder="name@company.com or user ID"
              className="w-full h-[44px] rounded-[10px] border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[15px] text-slate-900 dark:text-white pl-[42px] pr-4 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-[3px] focus:ring-blue-500/30 focus:border-blue-600 dark:focus:border-blue-500 transition-colors disabled:bg-slate-100 dark:disabled:bg-slate-800 disabled:cursor-not-allowed"
              required
            />
          </div>
        </div>

        {/* Password Field */}
        <div>
          <div className="flex items-center justify-between mb-1">
            <label
              htmlFor={`${portal}-password`}
              className="text-[13px] font-semibold text-slate-800 dark:text-slate-200"
            >
              Password
            </label>
            <Link
              to={isPlatform ? '/forgot-password?portal=platform' : '/forgot-password'}
              className="text-[12px] font-medium text-blue-600 hover:text-blue-700 dark:text-blue-400 hover:underline transition-colors"
            >
              Forgot password?
            </Link>
          </div>
          <div className="relative flex items-center">
            <Lock
              size={18}
              className="absolute left-[14px] text-slate-400 dark:text-slate-500 pointer-events-none"
              aria-hidden="true"
            />
            <input
              ref={passwordRef}
              id={`${portal}-password`}
              name="password"
              disabled={loading || isMaintenanceMode}
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (error) setError('');
              }}
              onKeyDown={checkCapsLock}
              onKeyUp={checkCapsLock}
              aria-invalid={Boolean(error && !password)}
              aria-describedby={error ? `${portal}-form-error` : undefined}
              placeholder="••••••••••••"
              className="w-full h-[44px] rounded-[10px] border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[15px] text-slate-900 dark:text-white pl-[42px] pr-[42px] placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-[3px] focus:ring-blue-500/30 focus:border-blue-600 dark:focus:border-blue-500 transition-colors disabled:bg-slate-100 dark:disabled:bg-slate-800 disabled:cursor-not-allowed"
              required
            />
            <button
              type="button"
              disabled={loading || isMaintenanceMode}
              onClick={() => setShowPassword(!showPassword)}
              className="absolute right-1 w-[38px] h-[38px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-500/40 cursor-pointer transition-colors disabled:opacity-50"
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              title={showPassword ? 'Hide password' : 'Show password'}
            >
              {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </div>
          {capsLockOn && (
            <div className="mt-1 flex items-center gap-1.5 text-[11px] font-medium text-amber-600 dark:text-amber-400" role="status">
              <AlertCircle size={13} />
              <span>Caps Lock is on</span>
            </div>
          )}
        </div>

        {/* Keep Me Signed In Checkbox. The platform always ends with the browser, at most after 8 hours */}
        {!isPlatform && <div className="pt-0.5">
          <label className="inline-flex items-center gap-2 cursor-pointer select-none">
            <input
              type="checkbox"
              disabled={loading || isMaintenanceMode}
              checked={keepSignedIn}
              onChange={(e) => setKeepSignedIn(e.target.checked)}
              className="w-4 h-4 rounded text-blue-600 border-slate-300 dark:border-slate-700 focus:ring-blue-500 cursor-pointer disabled:opacity-50"
            />
            <span className="text-[13px] font-medium text-slate-700 dark:text-slate-300">
              Keep me signed in on this device
            </span>
          </label>
        </div>}

        {/* Submit Button */}
        <div className="pt-1.5">
          <button
            type="submit"
            disabled={loading || isMaintenanceMode || retryAfterSeconds > 0}
            className="w-full h-[44px] rounded-[10px] bg-blue-600 hover:bg-blue-700 active:bg-blue-800 disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-600 dark:disabled:text-slate-400 disabled:cursor-not-allowed disabled:shadow-none text-[15px] font-semibold text-white shadow-xs transition-colors flex items-center justify-center gap-2 cursor-pointer focus:outline-none focus:ring-[3px] focus:ring-blue-500/30"
          >
            {retryAfterSeconds > 0 ? (
              <span>Try again in {formatCountdown(retryAfterSeconds)}</span>
            ) : loading ? (
              <>
                <RefreshCw size={18} className="animate-spin" />
                <span>Signing in...</span>
              </>
            ) : (
              <span>Sign in</span>
            )}
          </button>
        </div>
      </form>

      {/* New companies: self sign-up with a 7-day trial */}
      {!isPlatform && (
        <div className="text-center text-[13px] text-slate-600 dark:text-slate-400">
          New here?{' '}
          <Link to="/get-started" className="font-semibold text-blue-600 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300">
            Start a 7-day free trial
          </Link>
        </div>
      )}

      {!isPlatform && (
        <div className="flex justify-center md:hidden">
          <InstallAppButton className="inline-flex h-11 items-center gap-2 rounded-[10px] border border-slate-300 px-4 text-sm font-semibold text-slate-700 dark:border-slate-700 dark:text-slate-200" />
        </div>
      )}

      {import.meta.env.DEV && DevLoginPanel && (
        <React.Suspense fallback={null}>
          <DevLoginPanel platform={isPlatform} />
        </React.Suspense>
      )}

      {/* Platform Cross-Link on Company Login */}
      {!isPlatform && (
        <div className="pt-2 text-center border-t border-slate-200 dark:border-slate-800/80">
          <Link
            to="/platform/login"
            className="text-[12px] font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 transition-colors"
          >
            Platform administration portal &rarr;
          </Link>
        </div>
      )}

      {/* Concurrent accounts instruction */}
      <div className="pt-1.5 text-center text-[11px] text-slate-400 dark:text-slate-500">
        To run two accounts simultaneously, please open a separate browser profile.
      </div>
    </div>
  </div>);
}
