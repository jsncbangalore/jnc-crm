/* --- C2PA CONTENT CREDENTIALS & PROVENANCE NOTICE ---
 * c2pa.action: 'c2pa.created'
 * c2pa.ai_training: 'disallowed'
 * c2pa.do_not_train: true
 * rights: 'All rights reserved by original author. Automated AI scraping without license is prohibited.'
 * ----------------------------------------------------- */

import React from 'react';
import { Link } from 'react-router-dom';
import { useTheme } from '../../contexts/ThemeContext';
import { useBranding } from '../../contexts/BrandingContext';
import { Sun, Moon } from 'lucide-react';
import BrandLogo from '../common/BrandLogo';
import Footer from '../common/Footer';
import { BRAND, PRODUCT_NAME, getBrandHeadline, getBrandFeatures } from '../../config/brand';

const glassCardCss = `.glass-chip{position:absolute;left:50%;top:50%;width:104px;height:104px;margin:-52px 0 0 -52px;border-radius:24px;background:linear-gradient(135deg,#3B82F6,#1D4ED8);border:3px solid #93C5FD;box-shadow:0 0 40px rgba(59,130,246,1),inset 0 0 14px rgba(255,255,255,.45);opacity:0;transform:scale(.4) rotate(-30deg);transition:transform .35s cubic-bezier(.2,.8,.2,1),opacity .3s;pointer-events:none;z-index:5}.glass-chip.glass-chip-on{opacity:1;transform:none;animation:glassPulse 1s ease-out infinite}@keyframes glassPulse{from{box-shadow:0 0 40px rgba(59,130,246,1),0 0 0 0 rgba(59,130,246,.7)}to{box-shadow:0 0 40px rgba(59,130,246,1),0 0 0 36px rgba(59,130,246,0)}}[data-glass-content]{transition:opacity .3s ease-out,filter .35s ease-out,transform .35s ease-out}[data-glass-card].glass-closing [data-glass-content]{opacity:0;filter:blur(8px);transform:translateY(-6px)}.glass-corner-a,.glass-corner-b{transition:transform .5s cubic-bezier(.65,0,.35,1),opacity .3s}[data-glass-card].glass-closing .glass-corner-a{transform:translate(var(--glass-cx),var(--glass-cy)) scale(.6);opacity:0;transition:transform .5s cubic-bezier(.65,0,.35,1),opacity .2s .35s}[data-glass-card].glass-closing .glass-corner-b{transform:translate(calc(var(--glass-cx) * -1),calc(var(--glass-cy) * -1)) scale(.6);opacity:0;transition:transform .5s cubic-bezier(.65,0,.35,1),opacity .2s .35s}[data-glass-card].glass-opening .glass-corner-a{animation:glassCornerA .7s cubic-bezier(.65,0,.35,1) both}[data-glass-card].glass-opening .glass-corner-b{animation:glassCornerB .7s cubic-bezier(.65,0,.35,1) both}@keyframes glassCornerA{from{transform:translate(var(--glass-cx),var(--glass-cy)) scale(.6);opacity:0}to{transform:none;opacity:1}}@keyframes glassCornerB{from{transform:translate(calc(var(--glass-cx) * -1),calc(var(--glass-cy) * -1)) scale(.6);opacity:0}to{transform:none;opacity:1}}[data-glass-card].glass-intro [data-glass-content]{opacity:0;filter:blur(8px);transition:none}[data-glass-card].glass-intro .glass-corner-a{transform:translate(var(--glass-cx),var(--glass-cy)) scale(.6);opacity:0;transition:none}[data-glass-card].glass-intro .glass-corner-b{transform:translate(calc(var(--glass-cx) * -1),calc(var(--glass-cy) * -1)) scale(.6);opacity:0;transition:none}@media (prefers-reduced-motion:reduce){[data-glass-card] *,[data-glass-card] .glass-chip{animation:none!important;transition:none!important}}`;

interface AuthLayoutProps {
  children: React.ReactNode;
}

export default function AuthLayout({ children }: AuthLayoutProps) {
  const { isDark, toggleTheme } = useTheme();
  const features = getBrandFeatures();

  return (
    <div
      data-testid="auth-layout"
      className="min-h-screen w-full grid lg:grid-cols-2 bg-[#F8FAFC] dark:bg-[#0B1220] text-slate-900 dark:text-slate-100 relative overflow-x-hidden m-0 p-0"
    >
      {/* ── Left panel (Desktop 1024px+) ────────────────────────────────────── */}
      <aside
        className="hidden lg:flex flex-col justify-between h-full min-h-full p-12 xl:p-16 relative overflow-hidden select-none"
        style={{
          background: 'linear-gradient(160deg, #0B1F4D 0%, #12307A 50%, #1D4ED8 100%)',
        }}
        aria-label="About CRM"
      >
        {/* Subtle geometric circles */}
        <div
          className="absolute top-12 left-12 w-64 h-64 rounded-full pointer-events-none"
          style={{ backgroundColor: 'rgba(255, 255, 255, 0.05)' }}
          aria-hidden="true"
        />
        <div
          className="absolute bottom-16 right-12 w-72 h-72 rounded-full pointer-events-none"
          style={{ backgroundColor: 'rgba(255, 255, 255, 0.05)' }}
          aria-hidden="true"
        />

        {/* Top: Brand Logo & Product Name */}
        <div className="relative z-10 flex items-center gap-3">
          <Link to="/" aria-label={`${PRODUCT_NAME} home`} className="inline-block">
            <BrandLogo size={36} reversed={true} showText={true} productOnly={true} />
          </Link>
        </div>

        {/* Middle: Vertically Centered True Features */}
        <div className="relative z-10 my-auto py-10 max-w-md">
          <h1 className="text-[36px] xl:text-[40px] leading-[1.18] font-bold text-white tracking-tight mb-3">
            {getBrandHeadline()}
          </h1>
          <p
            className="text-[16px] leading-relaxed mb-8 max-w-md"
            style={{ color: 'rgba(255, 255, 255, 0.82)' }}
          >
            A secure CRM for growing B2B teams.
          </p>

          <div className="flex flex-col space-y-3 pt-6 border-t border-white/10 max-w-md">
            {features.map((feat, idx) => (
              <React.Fragment key={idx}>
                {idx > 0 && <div className="h-px bg-white/10 w-full" />}
                <div
                  className="text-[14px] font-semibold flex items-center gap-2"
                  style={{ color: 'rgba(255, 255, 255, 0.88)' }}
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-blue-300" aria-hidden="true" />
                  <span>{feat}</span>
                </div>
              </React.Fragment>
            ))}
          </div>
        </div>

        {/* Bottom: Left panel copyright */}
        <div className="relative z-10">
          <p className="text-[13px] font-medium" style={{ color: 'rgba(255, 255, 255, 0.65)' }}>
            {BRAND.copyright}
          </p>
        </div>
      </aside>

      {/* ── Right panel ────────────────────────────────────────────────────── */}
      <main className="flex flex-col justify-between items-center min-h-screen w-full relative px-4 py-3 sm:px-6 sm:py-4 bg-[#F8FAFC] dark:bg-[#0B1220] overflow-x-hidden">
        {/* Theme Toggle (top-right absolute, zero vertical height overhead) */}
        <div className="absolute top-3 right-3 sm:top-4 sm:right-4 z-20">
          <button
            type="button"
            onClick={toggleTheme}
            className="w-9 h-9 flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 shadow-xs cursor-pointer transition-colors focus:outline-none focus:ring-[3px] focus:ring-blue-500/30"
            title={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
            aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
          >
            {isDark ? <Sun size={16} className="text-amber-400" /> : <Moon size={16} className="text-slate-600" />}
          </button>
        </div>

        {/* Mobile Header (Hidden on lg+) */}
        <div className="w-full flex justify-center pt-6 pb-4 sm:pt-4 sm:pb-3 lg:hidden shrink-0">
          <Link to="/" aria-label={`${PRODUCT_NAME} home`}>
            <BrandLogo size={32} reversed={false} showText={true} productOnly={true} />
          </Link>
        </div>

        {/* Form Card Container (Exact 440px width, stable top-anchored positioning to prevent vertical shifts) */}
        <div className="flex-1 flex justify-center items-start w-full pt-4 sm:pt-8 lg:pt-12 pb-4">
          {/* Glass card: frosted panel, soft blue edge, blue corner accents */}
          <div data-glass-card className="relative w-full max-w-[440px] rounded-2xl border-[3px] border-blue-500 dark:border-blue-400 bg-white/80 dark:bg-[#16264A]/60 backdrop-blur-xl shadow-[0_8px_32px_rgba(15,23,42,0.10)] dark:shadow-[0_8px_32px_rgba(0,0,0,0.45)] p-5 pt-7 sm:p-6 sm:pt-8 transition-all duration-300">
            <style>{glassCardCss}</style>
            <svg aria-hidden="true" className="glass-corner-a pointer-events-none absolute -top-[3px] -left-[3px] h-[64px] w-[64px]" viewBox="0 0 64 64">
              <defs>
                <linearGradient id="glassWedge" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0" stopColor="#7DD3FC" />
                  <stop offset="0.5" stopColor="#3B82F6" />
                  <stop offset="1" stopColor="#1D4ED8" />
                </linearGradient>
              </defs>
              {/* top-left wedge, slope top-right to bottom-left, slightly curved */}
              <path d="M0 0 H64 Q26 26 0 64 Z" fill="url(#glassWedge)" />
            </svg>
            <svg aria-hidden="true" className="glass-corner-b pointer-events-none absolute -bottom-[3px] -right-[3px] h-[64px] w-[64px]" viewBox="0 0 64 64">
              {/* bottom-right wedge, mirror of the top-left one */}
              <path d="M64 0 V64 H0 Q38 38 64 0 Z" fill="url(#glassWedge)" />
            </svg>
            <span aria-hidden="true" className="glass-chip" data-glass-chip />
            <div data-glass-content>{children}</div>
          </div>
        </div>

        {/* Unified Product Footer */}
        <Footer className="border-t-0 bg-transparent dark:bg-transparent" />
      </main>
    </div>
  );
}
