/**
 * First-visit welcome note and a short "what is what" tour, shown after self sign-up.
 *
 * Opens when:
 *  - the signed-in user has not seen it yet (user.onboardingSeenAt === null, set by the API), or
 *  - sign-up sets sessionStorage 'crm_welcome_tour' = '1' (GetStartedPage), or
 *  - something dispatches window event 'crm:open-tour' (the trial banner's "Take the tour").
 * Closing or finishing it tells the API (POST /auth/onboarding/seen), so it shows once per user.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  Users,
  UserPlus,
  ClipboardList,
  FolderKanban,
  FileText,
  Receipt,
  Truck,
  Settings,
  Sparkles,
  X,
  ArrowLeft,
  ArrowRight,
  LucideIcon,
} from 'lucide-react';
import { useAllowedPages } from '../../hooks/useAllowedPages';
import { PROJECTS_ON, projectsWord } from '../../utils/business';
import { PRODUCT_NAME } from '../../config/brand';
import { api } from '../../services/api';

export const WELCOME_TOUR_FLAG = 'crm_welcome_tour';
export const OPEN_TOUR_EVENT = 'crm:open-tour';
const DONE_THIS_SESSION = 'crm_onboarding_done';

interface TourStep {
  icon: LucideIcon;
  title: string;
  text: string;
  points: string[];
  to: string;
  open: string;
  /** the step is left out when this person or company does not have the page */
  page?: string;
}

const tourSteps = (orders: boolean, work: string): TourStep[] => [
  {
    icon: LayoutDashboard,
    title: 'What is the dashboard?',
    text: 'Your home screen. It sums up today\'s work in one place.',
    points: ['New leads and follow-ups due today', orders ? 'Open quotations, orders and unpaid invoices' : 'Open quotations and unpaid invoices', 'What your team did today'],
    to: '/dashboard',
    open: 'Open dashboard',
  },
  {
    icon: UserPlus,
    title: 'What is a lead?',
    text: 'A lead is a person or company that may buy from you: a phone call, an email, a website inquiry.',
    points: ['Add a lead by hand, import from Excel, or get it from your website form', 'Give it a stage (new, contacted, quoted…) and a follow-up date', 'When they buy, the lead becomes a customer'],
    to: '/leads',
    open: 'Open leads',
    page: 'leads',
  },
  {
    icon: Users,
    title: 'What is a customer?',
    text: 'A customer is a company you sell to. One record keeps everything about them.',
    points: ['Contacts, address, state and GSTIN', orders ? 'All their quotes, orders, invoices and payments' : 'All their quotes, invoices and payments', 'Their ledger: what they owe you'],
    to: '/customers',
    open: 'Open customers',
  },
  {
    icon: FileText,
    title: 'What is a quotation?',
    text: 'A quotation is a priced offer you send before the sale.',
    points: ['Pick items, quantity and price; GST is worked out for you', 'Send it as a PDF by email', orders ? 'When the customer agrees, turn it into an order in one click' : 'When the customer agrees, approve it and make the invoice from it'],
    to: '/quotations',
    open: 'Open quotations',
    page: 'quotations',
  },
  {
    icon: ClipboardList,
    title: 'What is a sales order?',
    text: 'A sales order is a confirmed sale you now have to deliver.',
    points: ['Made from a quotation, so nothing is typed twice', 'Shows what is delivered and what is still pending', 'Becomes the invoice when you bill'],
    to: '/orders',
    open: 'Open orders',
    page: 'orders',
  },
  {
    icon: Receipt,
    title: 'What is a GST invoice?',
    text: 'The bill for what you sold, with the right GST. Payments are recorded against it.',
    points: ['Tax invoice, proforma, delivery challan, credit note', 'Automatic or manual invoice numbers', 'Record payments and see what is overdue'],
    to: '/invoices',
    open: 'Open invoices',
    page: 'invoices',
  },
  {
    icon: FolderKanban,
    title: work === 'Projects' ? 'What is a project?' : 'What is client work?',
    text: 'One place for the work you do for a customer.',
    points: ['Tasks, people, files and hours', 'What the customer pays, and when to invoice it', 'Profit after costs'],
    to: '/projects',
    open: `Open ${work.toLowerCase()}`,
    page: 'daily_activities',
  },
  {
    icon: Truck,
    title: 'What are shipments and stock?',
    text: 'Shipments send goods to customers; stock tells you what you have.',
    points: ['Courier, AWB and tracking number per shipment', 'Live stock by item and warehouse', 'Purchase bills from suppliers add stock'],
    to: '/shipments',
    open: 'Open shipments',
    page: 'shipments',
  },
  {
    icon: Settings,
    title: 'Your company and team',
    text: 'Do this first: your details appear on every document.',
    points: ['Branding: logo, stamp, signatory, GSTIN', 'Users: invite your team, each with a role', 'Two-step sign-in for extra safety'],
    to: '/settings/branding',
    open: 'Open branding',
    page: 'branding',
  },
];

function readFlag(): boolean {
  try {
    return sessionStorage.getItem(WELCOME_TOUR_FLAG) === '1';
  } catch {
    return false;
  }
}

function clearFlag() {
  try {
    sessionStorage.removeItem(WELCOME_TOUR_FLAG);
    sessionStorage.setItem(DONE_THIS_SESSION, '1');
  } catch {
    /* ignore */
  }
}

function doneThisSession(): boolean {
  try {
    return sessionStorage.getItem(DONE_THIS_SESSION) === '1';
  } catch {
    return false;
  }
}

function formatDate(d: string | Date): string {
  return new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

export default function WelcomeTour() {
  const { user, hasPage } = useAllowedPages();
  const navigate = useNavigate();
  const STEPS = tourSteps(hasPage('orders'), projectsWord(user?.tenant?.businessTypes)).filter((s) => (PROJECTS_ON || s.to !== '/projects') && (!s.page || hasPage(s.page)));
  const lastStep = STEPS.length - 1;
  // -1 = welcome note, 0..n-1 = tour steps, null = closed
  const [stepIndex, setStepIndex] = useState<number | null>(() => (readFlag() ? -1 : null));
  const dialogRef = useRef<HTMLDivElement>(null);
  const primaryRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const open = (e: Event) => setStepIndex((e as CustomEvent).detail === 'welcome' ? -1 : 0);
    window.addEventListener(OPEN_TOUR_EVENT, open);
    return () => window.removeEventListener(OPEN_TOUR_EVENT, open);
  }, []);

  // First sign-in of a new user: open the welcome note once.
  const hasCompany = Boolean(user?.tenantId || user?.tenant?.id);
  const notSeen = hasCompany && (user as any)?.onboardingSeenAt === null;
  useEffect(() => {
    if (notSeen && !doneThisSession()) setStepIndex((s) => (s === null ? -1 : s));
  }, [notSeen]);

  const close = useCallback(() => {
    clearFlag();
    setStepIndex(null);
    if (notSeen) {
      api.post('/auth/onboarding/seen').catch(() => {});
      // Keep the saved copy of the user in step, so a new tab does not open it again.
      try {
        const saved = localStorage.getItem('crm_user');
        if (saved) {
          const u = JSON.parse(saved);
          if (u && u.id === user?.id) localStorage.setItem('crm_user', JSON.stringify({ ...u, onboardingSeenAt: new Date().toISOString() }));
        }
      } catch {
        /* ignore */
      }
    }
  }, [notSeen, user?.id]);

  // Escape closes; focus the main button of each step
  useEffect(() => {
    if (stepIndex === null) return;
    primaryRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
      if (e.key === 'ArrowRight' && stepIndex >= 0 && stepIndex < lastStep) setStepIndex(stepIndex + 1);
      if (e.key === 'ArrowLeft' && stepIndex > 0) setStepIndex(stepIndex - 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [stepIndex, close, lastStep]);

  if (stepIndex === null || !user || !hasCompany) return null;

  const firstName = (user.name || '').trim().split(/\s+/)[0] || 'there';
  const trialEndsAt = (user.tenant as any)?.trialEndsAt as string | null | undefined;
  const companyName = user.tenant?.name || 'Your company';

  const shell = (content: React.ReactNode, label: string) => (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm" role="presentation">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        className="relative w-full max-w-lg rounded-3xl border border-slate-200 bg-white p-6 text-slate-800 shadow-2xl dark:border-[#2A3760] dark:bg-[#121933] dark:text-[#E6EAF5] sm:p-8"
      >
        <button
          type="button"
          onClick={close}
          aria-label="Close"
          className="absolute right-4 top-4 inline-flex h-9 w-9 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 dark:text-[#8C97B8] dark:hover:bg-white/5"
        >
          <X size={18} />
        </button>
        {content}
      </div>
    </div>
  );

  if (stepIndex === -1) {
    return shell(
      <div className="flex flex-col gap-5">
        <span className="inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-[#2E5EFF] text-white" aria-hidden="true">
          <Sparkles size={26} />
        </span>
        <div>
          <h2 className="text-2xl font-extrabold text-slate-900 dark:text-white">Thank you for choosing {PRODUCT_NAME}!</h2>
          <p className="mt-2 leading-relaxed text-slate-600 dark:text-[#B8C2DE]">
            Welcome, {firstName}. <strong className="text-slate-900 dark:text-white">{companyName}</strong> is ready.
            {trialEndsAt ? (
              <>
                {' '}Your free trial runs until <strong className="text-slate-900 dark:text-white">{formatDate(trialEndsAt)}</strong>.
              </>
            ) : null}
          </p>
        </div>
        <ul className="flex flex-col gap-2 rounded-2xl bg-slate-50 p-4 text-sm text-slate-700 dark:bg-[#0E1430] dark:text-[#C7D2F0]">
          <li>Next, a short tour shows what each part does, one step at a time.</li>
        </ul>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={close}
            className="rounded-full border border-slate-300 px-5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-100 dark:border-[#2A3760] dark:text-[#E6EAF5] dark:hover:bg-white/5"
          >
            Skip for now
          </button>
          <button
            ref={primaryRef}
            type="button"
            onClick={() => setStepIndex(0)}
            className="rounded-full bg-[#2E5EFF] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#1D4ED8]"
          >
            Show me around
          </button>
        </div>
      </div>,
      `Welcome to ${PRODUCT_NAME}`,
    );
  }

  const step = STEPS[stepIndex];
  const Icon = step.icon;
  const last = stepIndex === lastStep;

  return shell(
    <div className="flex flex-col gap-5">
      <div className="flex items-center gap-3 pr-10">
        <span className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-teal-50 text-teal-700 dark:bg-[#0E1430] dark:text-[#5EEAD4]" aria-hidden="true">
          <Icon size={24} />
        </span>
        <div>
          <p className="text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-[#8C97B8]">
            Step {stepIndex + 1} of {STEPS.length}
          </p>
          <h2 className="text-xl font-extrabold text-slate-900 dark:text-white">{step.title}</h2>
        </div>
      </div>
      <p className="text-slate-600 dark:text-[#B8C2DE]">{step.text}</p>
      <ul className="flex flex-col gap-2">
        {step.points.map((p) => (
          <li key={p} className="flex items-start gap-2 text-sm text-slate-700 dark:text-[#C7D2F0]">
            <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-teal-600 dark:bg-[#5EEAD4]" aria-hidden="true" />
            {p}
          </li>
        ))}
      </ul>
      <button
        type="button"
        onClick={() => {
          close();
          navigate(step.to);
        }}
        className="self-start text-sm font-semibold text-[#2E5EFF] hover:underline dark:text-[#8FB0FF]"
      >
        {step.open} →
      </button>
      <div className="flex gap-1.5" aria-hidden="true">
        {STEPS.map((_, i) => (
          <span key={i} className={`h-1.5 flex-1 rounded-full ${i <= stepIndex ? 'bg-[#2E5EFF]' : 'bg-slate-200 dark:bg-[#2A3760]'}`} />
        ))}
      </div>
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => (stepIndex === 0 ? setStepIndex(-1) : setStepIndex(stepIndex - 1))}
          className="inline-flex items-center gap-1 rounded-full px-3 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-100 dark:text-[#B8C2DE] dark:hover:bg-white/5"
        >
          <ArrowLeft size={16} aria-hidden="true" /> Back
        </button>
        <button
          ref={primaryRef}
          type="button"
          onClick={() => (last ? close() : setStepIndex(stepIndex + 1))}
          className="inline-flex items-center gap-1 rounded-full bg-[#2E5EFF] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#1D4ED8]"
        >
          {last ? 'Start using ' + PRODUCT_NAME : 'Next'} {!last && <ArrowRight size={16} aria-hidden="true" />}
        </button>
      </div>
    </div>,
    `Tour: ${step.title}`,
  );
}
