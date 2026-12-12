/**
 * Email-first entry: one card for "sign in or start a 7-day trial".
 *
 *   email -> (has an account) password form (the normal sign-in, email filled in)
 *         -> (new)            6-digit email code -> company details -> signed in -> home page,
 *                             where a welcome note and a short tour open (WelcomeTour)
 *
 * Routes: /get-started and /signup. The index page passes the typed email in router state.
 */
import React, { useEffect, useRef, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { Sun, Moon, X, ArrowLeft, Loader2 } from 'lucide-react';
import BrandLogo from '../components/common/BrandLogo';
import AuthLoginForm, { isSignInExitHeld } from '../components/auth/AuthLoginForm';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import { signupApi, getApiErrorMessage } from '../services/api';
import { GST_STATE_CODE_BY_NAME, checkGstinMatchesState } from '../utils/taxValidation';
import { getRoleRedirectPath } from '../utils/roles';
import { PRODUCT_NAME } from '../config/brand';
import { BUSINESS_TYPES, pagesFor } from '../utils/business';
import { WELCOME_TOUR_FLAG } from '../components/onboarding/WelcomeTour';

type Step = 'email' | 'signin' | 'code' | 'company' | 'creating';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const titleCase = (s: string) => s.replace(/\b\w/g, (c) => c.toUpperCase()).replace(/\bAnd\b/g, 'and');
const STATES = Array.from(new Set(Object.keys(GST_STATE_CODE_BY_NAME).filter((s) => s !== 'daman and diu' && s !== 'dadra and nagar haveli')))
  .map(titleCase)
  .sort();

/** Company code suggestion from the name: initials of the first words, else the first letters. */
function suggestCode(name: string): string {
  const words = name.toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').split(/\s+/).filter(Boolean)
    .filter((w) => !['PVT', 'PRIVATE', 'LTD', 'LIMITED', 'LLP', 'AND', 'THE', 'CO', 'COMPANY'].includes(w));
  if (words.length === 0) return '';
  const initials = words.map((w) => w[0]).join('');
  return (initials.length >= 3 ? initials : words[0].slice(0, 6)).slice(0, 8);
}

/** Message from our own API codes first; generic network/limit wording otherwise. */
function errorText(err: any): string {
  const data = err?.response?.data;
  const own = ['ACCOUNT_EXISTS', 'RESEND_TOO_SOON', 'TOO_MANY_CODES', 'EMAIL_NOT_SENT', 'CODE_INVALID', 'SIGNUP_EXPIRED', 'SIGNUP_USED', 'COMPANY_CODE_TAKEN'];
  if (data && own.includes(data.code) && typeof data.message === 'string') return data.message;
  if (err?.response?.status === 400 && data?.message) {
    return Array.isArray(data.message) ? data.message.join(' ') : String(data.message);
  }
  return getApiErrorMessage(err);
}

const input =
  'w-full rounded-xl border border-slate-300 bg-white px-3.5 py-3 text-[15px] text-slate-900 placeholder:text-slate-400 outline-none focus:border-[#2E5EFF] focus:ring-2 focus:ring-[#2E5EFF]/30 dark:border-[#2A3760] dark:bg-[#0B1020] dark:text-white dark:placeholder:text-[#8C97B8]';
const label = 'mb-1.5 block text-[13px] font-semibold text-slate-700 dark:text-[#C7D2F0]';
const btnPrimary =
  'inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#2E5EFF] px-5 py-3 text-[15px] font-bold text-white hover:bg-[#1D4ED8] disabled:cursor-not-allowed disabled:opacity-60 transition-colors';
const linkBtn = 'font-semibold text-[#2E5EFF] hover:underline dark:text-[#8FB0FF] disabled:opacity-50 disabled:no-underline';

export default function GetStartedPage() {
  const { isAuthenticated, user, isLoading, login } = useAuth();
  const { isDark, toggleTheme } = useTheme();
  const location = useLocation();
  const navigate = useNavigate();

  const [step, setStep] = useState<Step>('email');
  const [email, setEmail] = useState<string>(((location.state as any)?.email as string) || '');
  const [honeypot, setHoneypot] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [code, setCode] = useState('');
  const [resendIn, setResendIn] = useState(0);
  const [signupToken, setSignupToken] = useState('');

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [companyCode, setCompanyCode] = useState('');
  const [codeEdited, setCodeEdited] = useState(false);
  const [state, setState] = useState('Karnataka');
  const [gstin, setGstin] = useState('');
  const [types, setTypes] = useState<string[]>([]);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [acceptTerms, setAcceptTerms] = useState(false);

  const autoSubmitted = useRef(false);
  const headingRef = useRef<HTMLHeadingElement>(null);

  // Countdown for "Send a new code"
  useEffect(() => {
    if (resendIn <= 0) return;
    const t = window.setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => window.clearTimeout(t);
  }, [resendIn]);

  // Move focus to the step heading so screen readers announce each step
  useEffect(() => {
    headingRef.current?.focus();
  }, [step]);

  // Email typed on the index page: check it straight away
  useEffect(() => {
    if (!autoSubmitted.current && EMAIL_RE.test(email.trim()) && (location.state as any)?.email) {
      autoSubmitted.current = true;
      void submitEmail();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!codeEdited) setCompanyCode(suggestCode(companyName));
  }, [companyName, codeEdited]);

  if (!isLoading && isAuthenticated && user && step !== 'creating' && !isSignInExitHeld()) {
    return <Navigate to={(user as any).redirectPath || getRoleRedirectPath(user)} replace />;
  }

  const go = (next: Step) => {
    setError('');
    setNotice('');
    setStep(next);
  };

  async function submitEmail(e?: React.FormEvent) {
    e?.preventDefault();
    const value = email.trim().toLowerCase();
    if (!EMAIL_RE.test(value)) {
      setError('Enter a valid email address.');
      return;
    }
    setBusy(true);
    setError('');
    setNotice('Checking…');
    try {
      const { data } = await signupApi.identify(value, honeypot || undefined);
      setEmail(value);
      if (data?.status === 'existing') {
        go('signin');
      } else {
        await sendCode(value, true);
      }
    } catch (err) {
      setNotice('');
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function sendCode(value = email, moveToCodeStep = false) {
    setBusy(true);
    setError('');
    try {
      const { data } = await signupApi.requestCode(value, honeypot || undefined);
      setResendIn(Number(data?.resendAfterSeconds) || 60);
      if (moveToCodeStep) go('code');
      setNotice(`We sent a 6-digit code to ${value}.`);
    } catch (err: any) {
      const data = err?.response?.data;
      if (data?.code === 'ACCOUNT_EXISTS') {
        go('signin');
        return;
      }
      if (data?.code === 'RESEND_TOO_SOON' && moveToCodeStep) {
        // A code was sent a moment ago: let them type it.
        setResendIn(Number(data.retryAfterSeconds) || 60);
        go('code');
        setNotice(`Enter the code we sent to ${value}.`);
        return;
      }
      setNotice('');
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function submitCode(e: React.FormEvent) {
    e.preventDefault();
    if (!/^\d{6}$/.test(code.trim())) {
      setError('Enter the 6-digit code from the email.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const { data } = await signupApi.verifyCode(email, code.trim());
      setSignupToken(data.signupToken);
      go('company');
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function submitCompany(e: React.FormEvent) {
    e.preventDefault();
    const digits = phone.replace(/\D/g, '').slice(-10);
    if (name.trim().length < 2) return setError('Enter your name.');
    if (!/^[6-9]\d{9}$/.test(digits)) return setError('Enter a valid 10-digit mobile number.');
    if (companyName.trim().length < 2) return setError('Enter your company name.');
    if (!/^[A-Za-z0-9]{2,12}$/.test(companyCode.trim())) return setError('Company code: 2 to 12 letters or digits, no spaces.');
    const gst = gstin.trim().toUpperCase();
    if (gst) {
      const mismatch = checkGstinMatchesState(gst, state);
      if (mismatch) return setError(mismatch);
    }
    if (!types.length) return setError('Choose what your company does. You can choose more than one.');
    if (password.length < 12) return setError('Password must be at least 12 characters.');
    if (password !== confirm) return setError('The two passwords do not match.');
    if (!acceptTerms) return setError('Please accept the Terms and the Privacy policy.');

    setBusy(true);
    setError('');
    setStep('creating');
    try {
      const { data } = await signupApi.complete({
        signupToken,
        name: name.trim(),
        phone: digits,
        password,
        companyName: companyName.trim(),
        companyCode: companyCode.trim().toUpperCase(),
        state,
        gstin: gst || undefined,
        businessTypes: types,
        acceptTerms: true,
        website: honeypot || undefined,
      });
      // Sign the new administrator in through the normal sign-in.
      try {
        const result: any = await login(email, password, data.companyCode);
        if (result && !result.requiresCompanySelection && !result.requiresTwoFactor && !result.requiresTwoFactorSetup) {
          try {
            sessionStorage.setItem(WELCOME_TOUR_FLAG, '1');
          } catch {
            /* ignore */
          }
          navigate(result.redirectPath || getRoleRedirectPath(result), { replace: true });
          return;
        }
      } catch {
        /* fall through to the sign-in form */
      }
      navigate('/login', { replace: true, state: { email } });
    } catch (err: any) {
      const code = err?.response?.data?.code;
      setStep(code === 'SIGNUP_EXPIRED' || code === 'SIGNUP_USED' ? 'email' : 'company');
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  const progress = step === 'email' ? 1 : step === 'signin' || step === 'code' ? 2 : 3;

  return (
    <div className="relative flex min-h-screen items-center justify-center bg-[#F7F9FC] px-4 py-24 text-slate-800 bg-[radial-gradient(700px_400px_at_50%_0%,#DCE6FF_0%,transparent_70%)] dark:bg-[#0B1020] dark:text-[#E6EAF5] dark:bg-[radial-gradient(700px_400px_at_50%_0%,#17245A_0%,transparent_70%)]">
      <Link to="/" aria-label={`${PRODUCT_NAME} home`} className="absolute left-5 top-5 sm:left-9 sm:top-7">
        <BrandLogo size={30} reversed={isDark} showText={true} productOnly={true} />
      </Link>
      <div className="absolute right-5 top-5 flex gap-2 sm:right-8 sm:top-6">
        <button
          type="button"
          onClick={toggleTheme}
          aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
          className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-slate-300 hover:bg-slate-100 dark:border-[#2A3760] dark:hover:bg-white/5"
        >
          {isDark ? <Sun size={17} className="text-amber-300" /> : <Moon size={17} />}
        </button>
        <Link
          to="/"
          aria-label="Close and go back to the home page"
          className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-slate-300 hover:bg-slate-100 dark:border-[#2A3760] dark:hover:bg-white/5"
        >
          <X size={18} />
        </Link>
      </div>

      <main
        aria-labelledby="get-started-heading"
        className={`w-full ${step === 'signin' ? 'max-w-[460px]' : step === 'company' ? 'max-w-[560px]' : 'max-w-[460px]'} rounded-3xl border border-slate-200 bg-white p-6 shadow-[0_30px_80px_rgba(15,23,42,0.12)] dark:border-[#2A3760] dark:bg-[#121933] dark:shadow-[0_30px_80px_rgba(0,0,0,0.5)] sm:p-9`}
      >
        <div className="mb-6 flex gap-1.5" aria-hidden="true">
          {[1, 2, 3].map((i) => (
            <span key={i} className={`h-1 flex-1 rounded-full ${i <= progress ? 'bg-teal-600 dark:bg-[#5EEAD4]' : 'bg-slate-200 dark:bg-[#2A3760]'}`} />
          ))}
        </div>

        {/* Hidden from people; bots fill it in. */}
        <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
          <label htmlFor="gs-website">Website</label>
          <input id="gs-website" tabIndex={-1} autoComplete="off" value={honeypot} onChange={(e) => setHoneypot(e.target.value)} />
        </div>

        {error && (
          <p role="alert" className="mb-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200">
            {error}
          </p>
        )}

        {step === 'email' && (
          <form onSubmit={submitEmail} noValidate className="flex flex-col gap-4">
            <div>
              <h1 id="get-started-heading" ref={headingRef} tabIndex={-1} className="text-[28px] font-extrabold leading-tight text-slate-900 outline-none dark:text-white">
                Welcome to {PRODUCT_NAME}
              </h1>
              <p className="mt-1.5 text-sm text-slate-600 dark:text-[#B8C2DE]">Sign in, or start a 7-day free trial. Same first step.</p>
            </div>
            <div>
              <label htmlFor="gs-email" className={label}>
                Work email
              </label>
              <input
                id="gs-email"
                type="email"
                autoComplete="email"
                autoFocus
                className={input}
                placeholder="you@company.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            <button type="submit" className={btnPrimary} disabled={busy}>
              {busy ? <Loader2 size={18} className="animate-spin" aria-hidden="true" /> : null}
              {busy ? 'Checking…' : 'Continue'}
            </button>
            {busy && <p className="text-center text-xs text-slate-500 dark:text-[#8C97B8]">The first request can take a few seconds while the server wakes up.</p>}
          </form>
        )}

        {step === 'signin' && (
          <div className="flex flex-col gap-3">
            <button type="button" onClick={() => go('email')} className={`inline-flex items-center gap-1 self-start text-sm ${linkBtn}`}>
              <ArrowLeft size={15} aria-hidden="true" /> Use another email
            </button>
            <h1 id="get-started-heading" ref={headingRef} tabIndex={-1} className="sr-only">
              Sign in
            </h1>
            <AuthLoginForm portal="company" initialIdentifier={email} />
          </div>
        )}

        {step === 'code' && (
          <form onSubmit={submitCode} noValidate className="flex flex-col gap-4">
            <div>
              <h1 id="get-started-heading" ref={headingRef} tabIndex={-1} className="text-[28px] font-extrabold leading-tight text-slate-900 outline-none dark:text-white">
                Verify your email
              </h1>
              <p className="mt-1.5 text-sm text-slate-600 dark:text-[#B8C2DE]" aria-live="polite">
                {notice || `Enter the 6-digit code sent to ${email}.`}
              </p>
            </div>
            <div>
              <label htmlFor="gs-code" className={label}>
                Code
              </label>
              <input
                id="gs-code"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                autoFocus
                className={`${input} text-center text-2xl tracking-[0.4em]`}
                placeholder="000000"
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              />
            </div>
            <button type="submit" className={btnPrimary} disabled={busy}>
              {busy ? <Loader2 size={18} className="animate-spin" aria-hidden="true" /> : null}
              Verify
            </button>
            <p className="text-sm text-slate-600 dark:text-[#B8C2DE]">
              <button type="button" className={linkBtn} disabled={busy || resendIn > 0} onClick={() => sendCode(email)}>
                {resendIn > 0 ? `Send a new code in ${resendIn}s` : 'Send a new code'}
              </button>
              {' · '}
              <button type="button" className={linkBtn} onClick={() => go('email')}>
                Use another email
              </button>
            </p>
          </form>
        )}

        {(step === 'company' || step === 'creating') && (
          <form onSubmit={submitCompany} noValidate className="flex flex-col gap-4">
            <div>
              <h1 id="get-started-heading" ref={headingRef} tabIndex={-1} className="text-2xl font-extrabold leading-tight text-slate-900 outline-none dark:text-white">
                Set up your company
              </h1>
              <p className="mt-1.5 text-sm text-slate-600 dark:text-[#B8C2DE]">
                {email} is verified. Your 7-day free trial starts when you finish.
              </p>
            </div>
            <fieldset disabled={step === 'creating'} className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="gs-name" className={label}>Your name</label>
                <input id="gs-name" autoComplete="name" className={input} value={name} onChange={(e) => setName(e.target.value)} />
              </div>
              <div>
                <label htmlFor="gs-phone" className={label}>Mobile number</label>
                <input id="gs-phone" type="tel" inputMode="tel" autoComplete="tel" placeholder="98765 43210" className={input} value={phone} onChange={(e) => setPhone(e.target.value)} />
              </div>
              <div>
                <label htmlFor="gs-company" className={label}>Company name</label>
                <input id="gs-company" autoComplete="organization" className={input} value={companyName} onChange={(e) => setCompanyName(e.target.value)} />
              </div>
              <div>
                <label htmlFor="gs-code-name" className={label}>Company code</label>
                <input
                  id="gs-code-name"
                  className={`${input} uppercase`}
                  aria-describedby="gs-code-help"
                  value={companyCode}
                  onChange={(e) => {
                    setCodeEdited(true);
                    setCompanyCode(e.target.value.replace(/[^A-Za-z0-9]/g, '').slice(0, 12).toUpperCase());
                  }}
                />
                <p id="gs-code-help" className="mt-1 text-xs text-slate-500 dark:text-[#8C97B8]">Short name used on document numbers, e.g. JNC.</p>
              </div>
              <div>
                <label htmlFor="gs-state" className={label}>State</label>
                <select id="gs-state" className={input} value={state} onChange={(e) => setState(e.target.value)}>
                  {STATES.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="gs-gstin" className={label}>GSTIN (optional)</label>
                <input autoComplete="off" name="gstin" id="gs-gstin" className={`${input} uppercase`} maxLength={15} value={gstin} onChange={(e) => setGstin(e.target.value.toUpperCase())} />
              </div>
              <fieldset className="sm:col-span-2">
                <legend className={label}>What does your company do? Choose all that fit</legend>
                <div className="grid gap-2 sm:grid-cols-3">
                  {BUSINESS_TYPES.map(([key, title, text]) => (
                    <label key={key} className={`flex cursor-pointer items-start gap-2 rounded-xl border px-3 py-2.5 text-sm ${types.includes(key) ? 'border-[#2E5EFF] bg-[#2E5EFF]/5 dark:border-[#8FB0FF] dark:bg-[#8FB0FF]/10' : 'border-slate-300 dark:border-[#2A3760]'}`}>
                      <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0" checked={types.includes(key)} onChange={(e) => setTypes((t) => (e.target.checked ? [...t, key] : t.filter((x) => x !== key)))} />
                      <span>
                        <span className="block font-semibold text-slate-900 dark:text-white">{title}</span>
                        <span className="block text-xs text-slate-600 dark:text-[#B8C2DE]">{text}</span>
                      </span>
                    </label>
                  ))}
                </div>
                <p role="status" className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-[#B8C2DE]">
                  {types.length ? <>Your pages: {pagesFor(types).join(', ')}. You can change this later in Settings.</> : 'You only get the pages your company needs.'}
                </p>
              </fieldset>
              <div>
                <label htmlFor="gs-password" className={label}>Password</label>
                <input id="gs-password" type="password" autoComplete="new-password" aria-describedby="gs-pass-help" className={input} value={password} onChange={(e) => setPassword(e.target.value)} />
                <p id="gs-pass-help" className="mt-1 text-xs text-slate-500 dark:text-[#8C97B8]">At least 12 characters.</p>
              </div>
              <div>
                <label htmlFor="gs-confirm" className={label}>Confirm password</label>
                <input id="gs-confirm" type="password" autoComplete="new-password" className={input} value={confirm} onChange={(e) => setConfirm(e.target.value)} />
              </div>
            </fieldset>
            <label className="flex items-start gap-2.5 text-sm text-slate-700 dark:text-[#C7D2F0]">
              <input type="checkbox" className="mt-0.5 h-4 w-4" checked={acceptTerms} onChange={(e) => setAcceptTerms(e.target.checked)} disabled={step === 'creating'} />
              <span>
                I agree to the{' '}
                <Link to="/terms" target="_blank" className={linkBtn}>Terms</Link> and the{' '}
                <Link to="/privacy" target="_blank" className={linkBtn}>Privacy policy</Link>.
              </span>
            </label>
            <button type="submit" className={btnPrimary} disabled={busy}>
              {step === 'creating' ? <Loader2 size={18} className="animate-spin" aria-hidden="true" /> : null}
              {step === 'creating' ? 'Creating your company…' : 'Start 7-day free trial'}
            </button>
          </form>
        )}

        {step !== 'signin' && (
          <p className="mt-6 border-t border-slate-200 pt-4 text-center text-xs text-slate-500 dark:border-[#1C2645] dark:text-[#8C97B8]">
            Prefer a call first? <Link to="/contact" className={linkBtn}>Book a demo</Link>
          </p>
        )}
      </main>
    </div>
  );
}
