/**
 * One-click sign-in for testing on this computer. Loaded only by the dev server (import.meta.env.DEV).
 * It uses the normal sign-in with the demo accounts of the local test database, so there is no
 * passwordless way in on the server. Their password is set by the local start script only.
 */
import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { getApiErrorMessage } from '../../services/api';

export const LOCAL_DEMO_PASSWORD = 'Local-Demo-Only-1!';

const ACCOUNTS = [
  ['admin@demo.test', 'Admin'],
  ['accountant@demo.test', 'Accountant'],
  ['store@demo.test', 'Store'],
  ['sales@demo.test', 'Sales'],
  ['pm@demo.test', 'Project manager'],
  ['developer@demo.test', 'Developer'],
] as const;
const PLATFORM_ACCOUNTS = [['platform_owner@demo.test', 'Platform admin']] as const;

export default function DevLoginPanel({ platform = false }: { platform?: boolean }) {
  const { login, platformLogin } = useAuth();
  const navigate = useNavigate();
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  if (!['localhost', '127.0.0.1'].includes(window.location.hostname)) return null;

  const signIn = async (email: string) => {
    setBusy(email);
    setError('');
    try {
      const result: any = await (platform ? platformLogin : login)(email, LOCAL_DEMO_PASSWORD);
      if (result?.requiresTwoFactor || result?.requiresTwoFactorSetup) {
        setError('This account asks for 2-step verification. Run the local start script again.');
        return;
      }
      navigate(platform ? '/platform/home' : result?.redirectPath || '/dashboard', { replace: true });
    } catch (err) {
      setError(`${getApiErrorMessage(err)} Is the local test server running?`);
    } finally {
      setBusy('');
    }
  };

  return (
    <section aria-label="Dev login" className="rounded-xl border border-dashed border-amber-500 p-3">
      <p className="mb-2 text-xs font-bold text-amber-700 dark:text-amber-300">Dev login (this computer only)</p>
      <div className="grid grid-cols-3 gap-1.5">
        {(platform ? PLATFORM_ACCOUNTS : ACCOUNTS).map(([email, label]) => (
          <button
            key={email}
            type="button"
            disabled={Boolean(busy)}
            onClick={() => void signIn(email)}
            className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs font-semibold text-slate-800 hover:border-amber-500 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200"
          >
            {busy === email ? 'Signing in...' : label}
          </button>
        ))}
      </div>
      {error && <p role="alert" className="mt-2 text-xs text-red-600 dark:text-red-400">{error}</p>}
    </section>
  );
}
