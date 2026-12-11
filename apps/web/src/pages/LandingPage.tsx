/**
 * Public index page (design direction B: dark by default, with a light theme).
 * Sections: header, hero with "Continue with email", feature search, how it works,
 * security, pricing (7-day trial, prices to be announced), FAQ, call to action, footer.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Menu, X, Sun, Moon, Search, ShieldCheck, KeyRound, History, Lock, ArrowRight, Check } from 'lucide-react';
import BrandLogo from '../components/common/BrandLogo';
import Footer from '../components/common/Footer';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import { getRoleRedirectPath } from '../utils/roles';
import { PRODUCT_NAME } from '../config/brand';
import { FEATURE_CATEGORIES, FeatureCategory, searchFeatures } from '../content/featureCatalog';

/* Shared class strings: light first, dark: variants for the dark theme */
const page = 'bg-[#F7F9FC] text-slate-800 dark:bg-[#0B1020] dark:text-[#E6EAF5]';
const surface = 'bg-white border border-slate-200 dark:bg-[#121933] dark:border-[#233056]';
const surfaceInner = 'bg-slate-50 border border-slate-200 dark:bg-[#0E1430] dark:border-[#1C2645]';
const heading = 'text-slate-900 dark:text-white';
const muted = 'text-slate-600 dark:text-[#B8C2DE]';
const subtle = 'text-slate-500 dark:text-[#8C97B8]';
const accent = 'text-teal-700 dark:text-[#5EEAD4]';
const btnPrimary =
  'inline-flex items-center justify-center gap-2 rounded-full bg-[#2E5EFF] px-5 py-3 text-sm font-bold text-white hover:bg-[#1D4ED8] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2E5EFF] transition-colors';
const btnGhost =
  'inline-flex items-center justify-center gap-2 rounded-full border border-slate-300 px-5 py-3 text-sm font-semibold text-slate-800 hover:bg-slate-100 dark:border-[#2A3760] dark:text-[#E6EAF5] dark:hover:bg-white/5 transition-colors';
const navLink = 'text-sm font-medium text-slate-600 hover:text-slate-900 dark:text-[#B8C2DE] dark:hover:text-white transition-colors';

const NAV: { label: string; href?: string; to?: string }[] = [
  { label: 'Features', href: '#features' },
  { label: 'How it works', href: '#how' },
  { label: 'Pricing', href: '#pricing' },
  { label: 'Help', to: '/help' },
  { label: 'Contact', to: '/contact' },
];

function ThemeSwitch() {
  const { isDark, toggleTheme } = useTheme();
  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
      title={isDark ? 'Light theme' : 'Dark theme'}
      className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-slate-300 text-slate-700 hover:bg-slate-100 dark:border-[#2A3760] dark:text-[#E6EAF5] dark:hover:bg-white/5 transition-colors"
    >
      {isDark ? <Sun size={17} className="text-amber-300" /> : <Moon size={17} />}
    </button>
  );
}

function Header() {
  const [open, setOpen] = useState(false);
  const { isDark } = useTheme();
  const { user, isAuthenticated } = useAuth();
  const workspace = isAuthenticated && user ? ((user as any).redirectPath || getRoleRedirectPath(user)) : null;

  const navItems = NAV.map((n) =>
    n.to ? (
      <Link key={n.label} to={n.to} className={navLink} onClick={() => setOpen(false)}>
        {n.label}
      </Link>
    ) : (
      <a key={n.label} href={n.href} className={navLink} onClick={() => setOpen(false)}>
        {n.label}
      </a>
    ),
  );

  return (
    <header className="sticky top-0 z-40 border-b border-slate-200 bg-[#F7F9FC]/90 backdrop-blur-md dark:border-[#1C2645] dark:bg-[#0B1020]/90">
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-6 px-4 sm:px-6">
        <Link to="/" aria-label={`${PRODUCT_NAME} home`} className="flex items-center">
          <BrandLogo size={32} reversed={isDark} showText={true} productOnly={true} />
        </Link>
        <nav aria-label="Main" className="hidden flex-1 items-center gap-6 md:flex">
          {navItems}
        </nav>
        <div className="ml-auto hidden items-center gap-3 md:flex">
          <ThemeSwitch />
          {workspace ? (
            <Link to={workspace} className={btnPrimary}>
              Open workspace <ArrowRight size={16} />
            </Link>
          ) : (
            <>
              <Link to="/login" className={btnGhost.replace('py-3', 'py-2.5')}>
                Sign in
              </Link>
              <Link to="/get-started" className={btnPrimary.replace('py-3', 'py-2.5')}>
                Start free trial
              </Link>
            </>
          )}
        </div>
        <div className="ml-auto flex items-center gap-2 md:hidden">
          <ThemeSwitch />
          <button
            type="button"
            aria-label={open ? 'Close menu' : 'Open menu'}
            aria-expanded={open}
            onClick={() => setOpen((v) => !v)}
            className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-slate-300 dark:border-[#2A3760]"
          >
            {open ? <X size={18} /> : <Menu size={18} />}
          </button>
        </div>
      </div>
      {open && (
        <div className="border-t border-slate-200 px-4 pb-5 pt-3 dark:border-[#1C2645] md:hidden">
          <nav aria-label="Mobile" className="flex flex-col gap-3">
            {navItems}
          </nav>
          <div className="mt-4 flex flex-col gap-2">
            {workspace ? (
              <Link to={workspace} className={btnPrimary}>
                Open workspace
              </Link>
            ) : (
              <>
                <Link to="/get-started" className={btnPrimary}>
                  Start free trial
                </Link>
                <Link to="/login" className={btnGhost}>
                  Sign in
                </Link>
              </>
            )}
          </div>
        </div>
      )}
    </header>
  );
}

function Hero() {
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    // The email travels in router state, never in the URL.
    navigate('/get-started', { state: { email: email.trim() } });
  };

  return (
    <section
      id="top"
      className="px-4 pb-16 pt-20 text-center sm:px-6 sm:pt-24 bg-[radial-gradient(800px_380px_at_50%_0%,#DCE6FF_0%,transparent_70%)] dark:bg-[radial-gradient(800px_380px_at_50%_0%,#17245A_0%,transparent_70%)]"
    >
      <div className="mx-auto max-w-3xl">
        <p className={`inline-block rounded-full border border-slate-300 px-3.5 py-1.5 text-[13px] font-semibold dark:border-[#2A3760] ${accent}`}>
          GST-ready CRM for Indian businesses
        </p>
        <h1 className={`mt-6 text-4xl font-extrabold leading-[1.05] tracking-tight sm:text-6xl ${heading}`}>
          Sell, bill and ship from one workspace.
        </h1>
        <p className={`mx-auto mt-6 max-w-xl text-lg leading-relaxed ${muted}`}>
          Leads to quotations, orders, GST invoices, courier and stock: your whole team on one screen.
        </p>
        <form
          onSubmit={onSubmit}
          className="mx-auto mt-9 flex max-w-xl flex-col gap-2 rounded-3xl border border-slate-300 bg-white p-1.5 dark:border-[#2A3760] dark:bg-[#121933] sm:flex-row sm:rounded-full"
        >
          <label htmlFor="hero-email" className="sr-only">
            Work email
          </label>
          <input
            id="hero-email"
            type="email"
            autoComplete="email"
            placeholder="you@company.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="min-w-0 flex-1 rounded-full bg-transparent px-4 py-3 text-[15px] text-slate-900 placeholder:text-slate-400 outline-none dark:text-white dark:placeholder:text-[#8C97B8]"
          />
          <button type="submit" className={btnPrimary}>
            Continue with email
          </button>
        </form>
        <p className={`mt-3 text-[13px] ${subtle}`}>7-day free trial. Already a customer? You go straight to sign in.</p>
      </div>

      <div
        aria-label="Example dashboard"
        role="img"
        className={`mx-auto mt-14 grid max-w-5xl gap-3 rounded-3xl p-4 text-left sm:grid-cols-2 lg:grid-cols-4 ${surface}`}
      >
        {[
          { label: 'Open quotations', value: '24', note: '6 waiting for reply', tone: subtle },
          { label: 'Invoices due', value: '14', note: '3 overdue', tone: 'text-red-700 dark:text-red-300' },
          { label: 'Shipments today', value: '9', note: 'All tracked', tone: accent },
          { label: 'Low stock items', value: '5', note: 'Reorder soon', tone: 'text-amber-700 dark:text-amber-300' },
        ].map((s) => (
          <div key={s.label} className={`rounded-2xl p-4 ${surfaceInner}`}>
            <div className={`text-xs ${subtle}`}>{s.label}</div>
            <div className={`mt-1 text-3xl font-extrabold ${heading}`}>{s.value}</div>
            <div className={`mt-1 text-xs font-medium ${s.tone}`}>{s.note}</div>
          </div>
        ))}
      </div>
    </section>
  );
}

function FeatureSearch() {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<FeatureCategory | 'All'>('All');
  const inputRef = useRef<HTMLInputElement>(null);
  const results = useMemo(() => searchFeatures(query, category), [query, category]);

  // "/" focuses the search box (unless the user is already typing somewhere)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = document.activeElement as HTMLElement | null;
      const typing = el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
      if (e.key === '/' && !typing) {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const chip = (label: FeatureCategory | 'All') => {
    const on = category === label;
    return (
      <button
        key={label}
        type="button"
        aria-pressed={on}
        onClick={() => setCategory(label)}
        className={`min-h-[40px] rounded-full border px-3.5 text-[13px] font-bold transition-colors ${
          on
            ? 'border-teal-700 bg-teal-700 text-white dark:border-[#5EEAD4] dark:bg-[#5EEAD4] dark:text-[#0B1020]'
            : 'border-slate-300 text-slate-700 hover:bg-slate-100 dark:border-[#2A3760] dark:text-[#C7D2F0] dark:hover:bg-white/5'
        }`}
      >
        {label}
      </button>
    );
  };

  return (
    <section id="features" className="scroll-mt-20 px-4 py-20 sm:px-6">
      <div className="mx-auto max-w-7xl">
        <h2 className={`text-3xl font-extrabold tracking-tight sm:text-4xl ${heading}`}>Find any feature</h2>
        <p className={`mt-2 text-[17px] ${muted}`}>Type what you need. Every feature is included in the free trial.</p>
        <div className={`mt-7 rounded-3xl p-5 sm:p-6 ${surface}`}>
          <div className="flex items-center gap-3 rounded-2xl border border-slate-300 bg-[#F7F9FC] px-4 dark:border-[#2A3760] dark:bg-[#0B1020]">
            <Search size={20} className={subtle} aria-hidden="true" />
            <label htmlFor="feature-search" className="sr-only">
              Search features
            </label>
            <input
              ref={inputRef}
              id="feature-search"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="GST invoice, courier, stock, roles…"
              className="min-w-0 flex-1 bg-transparent py-3.5 text-base text-slate-900 placeholder:text-slate-400 outline-none dark:text-white dark:placeholder:text-[#8C97B8]"
            />
            <span className={`hidden text-xs sm:inline ${subtle}`} aria-live="polite">
              {results.length} found
            </span>
            <kbd className={`hidden rounded border border-slate-300 px-1.5 text-xs dark:border-[#2A3760] sm:inline ${subtle}`}>/</kbd>
          </div>
          <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Filter by category">
            {chip('All')}
            {FEATURE_CATEGORIES.map(chip)}
          </div>
          {results.length > 0 ? (
            <ul className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {results.map((f) => (
                <li key={f.id} className={`flex flex-col gap-1.5 rounded-2xl p-4 ${surfaceInner}`}>
                  <span className={`text-xs font-bold ${accent}`}>{f.category}</span>
                  <span className={`text-[15px] font-bold ${heading}`}>{f.title}</span>
                  <span className={`text-sm leading-relaxed ${muted}`}>{f.summary}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className={`mt-5 ${muted}`}>
              Nothing matches yet.{' '}
              <Link to="/contact" className="font-semibold text-[#2E5EFF] dark:text-[#8FB0FF]">
                Tell us what you need
              </Link>
              .
            </p>
          )}
        </div>
      </div>
    </section>
  );
}

function HowItWorks() {
  const steps = [
    { title: 'Create your company', text: 'Verify your email, then add your company name and GST state.' },
    { title: 'Bring your team and stock', text: 'Invite people by role and import products from Excel.' },
    { title: 'Bill and dispatch', text: 'Send a GST invoice and challan, ship it and track it to payment.' },
  ];
  return (
    <section id="how" className="scroll-mt-20 px-4 pb-20 sm:px-6">
      <div className="mx-auto max-w-7xl">
        <h2 className={`text-3xl font-extrabold tracking-tight sm:text-4xl ${heading}`}>Up and running in a day</h2>
        <ol className="mt-7 grid gap-4 md:grid-cols-3">
          {steps.map((s, i) => (
            <li key={s.title} className={`rounded-3xl p-6 ${surface}`}>
              <div className={`text-[13px] font-bold ${accent}`}>Step {i + 1}</div>
              <h3 className={`mt-2 text-xl font-bold ${heading}`}>{s.title}</h3>
              <p className={`mt-2 leading-relaxed ${muted}`}>{s.text}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

function Security() {
  const items = [
    { icon: KeyRound, title: 'Two-step sign-in', text: 'Authenticator app or email code.' },
    { icon: History, title: 'Audit logs', text: 'See who changed what, and when.' },
    { icon: Lock, title: 'Private company data', text: 'Each company sees only its own data.' },
    { icon: ShieldCheck, title: 'Session control', text: 'Idle sessions sign out on their own.' },
  ];
  return (
    <section className="px-4 pb-20 sm:px-6">
      <div className={`mx-auto grid max-w-7xl gap-6 rounded-3xl p-6 sm:p-8 md:grid-cols-4 ${surface}`}>
        {items.map(({ icon: Icon, title, text }) => (
          <div key={title} className="flex gap-3">
            <Icon size={22} className={`mt-0.5 shrink-0 ${accent}`} aria-hidden="true" />
            <div>
              <h3 className={`font-bold ${heading}`}>{title}</h3>
              <p className={`mt-1 text-sm ${muted}`}>{text}</p>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

function Pricing() {
  const plans = [
    { name: 'Starter', blurb: 'GST billing for small teams.', points: ['Leads, quotes and invoices', 'Customers and payments'], primary: false },
    { name: 'Professional', blurb: 'Stock, dispatch and analytics.', points: ['Everything in Starter', 'Inventory and shipments', 'Dashboard and ledger'], primary: true },
    { name: 'Enterprise', blurb: 'Many users and custom formats.', points: ['Everything in Professional', 'Enterprise-grade security and dedicated support', 'Help moving your data'], primary: false },
  ];
  return (
    <section id="pricing" className="scroll-mt-20 border-y border-slate-200 bg-white px-4 py-20 dark:border-[#1C2645] dark:bg-[#0E1430] sm:px-6">
      <div className="mx-auto max-w-7xl">
        <h2 className={`text-3xl font-extrabold tracking-tight sm:text-4xl ${heading}`}>Simple plans, 7 days free</h2>
        <p className={`mt-2 ${muted}`}>Prices are being finalised. Start a free trial today; no card needed.</p>
        <div className="mt-8 grid gap-4 md:grid-cols-3">
          {plans.map((p) => (
            <div
              key={p.name}
              className={`flex flex-col gap-3 rounded-3xl p-7 ${
                p.primary ? 'border-2 border-[#2E5EFF] bg-[#EEF2FF] dark:bg-[#16205A]' : surface
              }`}
            >
              <h3 className={`text-lg font-bold ${heading}`}>{p.name}</h3>
              <p className={`text-2xl font-extrabold ${heading}`}>{p.name === 'Enterprise' ? 'Talk to us' : 'Pricing soon'}</p>
              <p className={muted}>{p.blurb}</p>
              <ul className="flex flex-col gap-1.5">
                {p.points.map((pt) => (
                  <li key={pt} className={`flex items-start gap-2 text-sm ${muted}`}>
                    <Check size={16} className={`mt-0.5 shrink-0 ${accent}`} aria-hidden="true" />
                    {pt}
                  </li>
                ))}
              </ul>
              {p.name === 'Enterprise' ? (
                <Link to="/contact" className={`${btnGhost} mt-auto`}>
                  Book a demo
                </Link>
              ) : (
                <Link to="/get-started" className={`${p.primary ? btnPrimary : btnGhost} mt-auto`}>
                  Start free trial
                </Link>
              )}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function Faq() {
  const items = [
    { q: 'What happens after the 7-day trial?', a: 'Your data stays. Contact us to choose a plan and keep working.' },
    { q: 'Do I need a card to start?', a: 'No. You only need a work email to create your company.' },
    { q: 'Is my company data private?', a: 'Yes. Every company sees only its own data, with two-step sign-in and audit logs.' },
    { q: 'Can I use my own logo and invoice format?', a: 'Yes: logo, stamp, signatory and a print format per document type.' },
    { q: 'I already have an account. How do I sign in?', a: 'Enter your email above or use Sign in at the top of the page.' },
  ];
  return (
    <section id="faq" className="scroll-mt-20 px-4 py-20 sm:px-6">
      <div className="mx-auto max-w-3xl">
        <h2 className={`text-3xl font-extrabold tracking-tight sm:text-4xl ${heading}`}>Questions</h2>
        <div className="mt-6">
          {items.map((it) => (
            <details key={it.q} className="group border-b border-slate-200 py-4 dark:border-[#1C2645]">
              <summary className={`cursor-pointer list-none font-semibold ${heading}`}>
                <span className="flex items-center justify-between gap-4">
                  {it.q}
                  <span aria-hidden="true" className={`transition-transform group-open:rotate-45 ${subtle}`}>
                    +
                  </span>
                </span>
              </summary>
              <p className={`mt-2 ${muted}`}>{it.a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

function CallToAction() {
  return (
    <section className="px-4 pb-20 sm:px-6">
      <div className="mx-auto flex max-w-7xl flex-col gap-6 rounded-3xl bg-[#2E5EFF] p-8 sm:p-12 md:flex-row md:items-center md:justify-between">
        <h2 className="text-3xl font-extrabold text-white">Start your 7-day trial today</h2>
        <div className="flex flex-wrap gap-3">
          <Link to="/get-started" className="inline-flex items-center rounded-full bg-white px-5 py-3 text-sm font-extrabold text-[#1E3A8A] hover:bg-blue-50">
            Start free trial
          </Link>
          <Link to="/contact" className="inline-flex items-center rounded-full border border-blue-200 px-5 py-3 text-sm font-bold text-white hover:bg-white/10">
            Book a demo
          </Link>
        </div>
      </div>
    </section>
  );
}

export default function LandingPage() {
  return (
    <div className={`min-h-screen ${page}`}>
      <Header />
      <main>
        <Hero />
        <FeatureSearch />
        <HowItWorks />
        <Security />
        <Pricing />
        <Faq />
        <CallToAction />
      </main>
      <Footer />
    </div>
  );
}
