/**
 * "Enter your password again" before a dangerous platform action. services/api.ts opens it by itself when the server
 * asks for it (PASSWORD_NEEDED) and then sends the same request again. The answer counts for 5 minutes.
 */
import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';

function PasswordDialog({ check, onDone }: { check: (password: string) => Promise<void>; onDone: (ok: boolean) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => ref.current?.showModal(), []);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!password) return setError('Enter your password.');
    setBusy(true);
    setError('');
    try {
      await check(password);
      onDone(true);
    } catch (err: any) {
      const status = err?.response?.status;
      setError(!status ? 'Could not reach the server. Check your internet and try again.' : status === 429 ? 'Too many tries. Wait 15 minutes.' : 'This password is not right.');
      setPassword('');
      setBusy(false);
    }
  };
  return (
    <dialog
      ref={ref}
      aria-labelledby="password-title"
      onKeyDown={(e) => e.stopPropagation()}
      onCancel={(e) => {
        e.preventDefault();
        onDone(false);
      }}
      className="m-auto w-[calc(100%-2rem)] max-w-sm rounded-2xl border border-slate-200 bg-white p-0 text-left text-slate-900 shadow-2xl backdrop:bg-black/60 dark:border-[#2A3042] dark:bg-[#181B26] dark:text-slate-100"
    >
      <form onSubmit={send} className="p-5">
        <h2 id="password-title" className="text-base font-bold">Enter your password again</h2>
        <p className="mt-1 text-sm text-slate-700 dark:text-slate-300">This action needs it. It is not asked again for 5 minutes.</p>
        <label htmlFor="password-again" className="mb-1 mt-4 block text-sm font-semibold">Your password</label>
        <input
          id="password-again" type="password" autoFocus autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} aria-invalid={Boolean(error)}
          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-crm-blue focus:outline-none dark:border-[#2A3042] dark:bg-[#141722]"
        />
        {import.meta.env.DEV && ['localhost', '127.0.0.1'].includes(window.location.hostname) && (
          <button type="button" onClick={() => void import('../auth/DevLoginPanel').then((m) => setPassword(m.LOCAL_DEMO_PASSWORD))} className="mt-2 rounded-lg border border-dashed border-amber-500 px-2 py-1 text-xs font-semibold text-amber-700 dark:text-amber-300">
            Use the test password (this computer only)
          </button>
        )}
        {error && <p role="alert" className="mt-2 text-sm font-medium text-red-700 dark:text-red-300">{error}</p>}
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={() => onDone(false)} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold hover:bg-slate-100 dark:border-[#2A3042] dark:hover:bg-white/5">Cancel</button>
          <button type="submit" disabled={busy} className="btn-primary px-4 py-2 text-sm font-bold">{busy ? 'Checking' : 'Continue'}</button>
        </div>
      </form>
    </dialog>
  );
}

/** true when the password was right, false when the window was closed */
export function askPassword(check: (password: string) => Promise<void>): Promise<boolean> {
  return new Promise((resolve) => {
    const before = document.activeElement as HTMLElement | null;
    const box = document.body.appendChild(document.createElement('div'));
    const root = createRoot(box);
    root.render(
      <PasswordDialog
        check={check}
        onDone={(ok) => {
          root.unmount();
          box.remove();
          before?.focus?.();
          resolve(ok);
        }}
      />,
    );
  });
}
