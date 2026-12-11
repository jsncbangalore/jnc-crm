/**
 * Shown to companies on the 7-day free trial: days left, a tour link and how to activate.
 * When the trial ends the API stops sign-in and open sessions on its own.
 */
import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Clock, X } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { OPEN_TOUR_EVENT } from '../onboarding/WelcomeTour';

const DISMISS_KEY = 'crm_trial_banner_hidden';

export default function TrialBanner() {
  const { user } = useAuth();
  const [hidden, setHidden] = useState(() => {
    try {
      return sessionStorage.getItem(DISMISS_KEY) === '1';
    } catch {
      return false;
    }
  });

  const trialEndsAt = (user?.tenant as any)?.trialEndsAt as string | null | undefined;
  if (!(user?.tenantId || user?.tenant?.id) || !trialEndsAt) return null;

  const msLeft = new Date(trialEndsAt).getTime() - Date.now();
  const daysLeft = Math.max(0, Math.ceil(msLeft / (24 * 60 * 60 * 1000)));
  const urgent = daysLeft <= 2;
  if (hidden && !urgent) return null;

  const endDate = new Date(trialEndsAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  const text =
    msLeft <= 0
      ? 'Your free trial has ended.'
      : daysLeft === 1
        ? `Free trial: last day (ends ${endDate}).`
        : `Free trial: ${daysLeft} days left (ends ${endDate}).`;

  return (
    <div
      role="status"
      className={`flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2 text-xs font-medium ${
        urgent ? 'bg-amber-500 text-slate-950' : 'bg-[#2E5EFF] text-white'
      }`}
    >
      <span className="inline-flex items-center gap-1.5 font-bold">
        <Clock size={14} aria-hidden="true" />
        {text}
      </span>
      <span className="hidden sm:inline">After the trial, sign-in stops until the company is activated. Your data is kept.</span>
      <span className="ml-auto flex items-center gap-3">
        <button type="button" onClick={() => window.dispatchEvent(new CustomEvent(OPEN_TOUR_EVENT))} className="font-bold underline underline-offset-2">
          Take the tour
        </button>
        <Link to="/contact" className="font-bold underline underline-offset-2">
          Activate my company
        </Link>
        {!urgent && (
          <button
            type="button"
            aria-label="Hide for this session"
            onClick={() => {
              setHidden(true);
              try {
                sessionStorage.setItem(DISMISS_KEY, '1');
              } catch {
                /* ignore */
              }
            }}
            className="inline-flex h-6 w-6 items-center justify-center rounded-full hover:bg-white/20"
          >
            <X size={14} />
          </button>
        )}
      </span>
    </div>
  );
}
