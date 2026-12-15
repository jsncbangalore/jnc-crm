/** Bright or dark: the one place to choose it, at the top of the Settings menu. */
import React, { useEffect, useState } from 'react';
import { Moon, Sun } from 'lucide-react';
import { useTheme } from '../../contexts/ThemeContext';
import { COOKIE_CONSENT_EVENT, canStore, openCookiePreferencesPanel } from '../../utils/cookieConsent';

export default function ThemeChoice({ small }: { small?: boolean }) {
  const { isDark, toggleTheme, setTheme } = useTheme();
  const [kept, setKept] = useState(() => canStore('preferences'));
  useEffect(() => {
    const read = () => setKept(canStore('preferences'));
    window.addEventListener(COOKIE_CONSENT_EVENT, read);
    return () => window.removeEventListener(COOKIE_CONSENT_EVENT, read);
  }, []);

  if (small) {
    const label = isDark ? 'Change to bright' : 'Change to dark';
    return (
      <button type="button" onClick={toggleTheme} aria-label={label} title={label} className="flex w-full justify-center rounded-xl p-1.5 hover:bg-slate-100 dark:hover:bg-white/5">
        <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100 dark:bg-white/5">{isDark ? <Sun size={17} className="text-amber-400" /> : <Moon size={17} className="text-indigo-600" />}</span>
      </button>
    );
  }
  return (
    <div className="px-1 py-1">
      <div role="radiogroup" aria-label="Bright or dark" className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 dark:bg-white/5">
        {([['light', 'Bright', Sun], ['dark', 'Dark', Moon]] as const).map(([theme, label, Icon]) => {
          const on = (theme === 'dark') === isDark;
          return (
            <button
              key={theme} type="button" role="radio" aria-checked={on} onClick={() => setTheme(theme)}
              className={`flex h-10 items-center justify-center gap-2 rounded-lg text-sm font-bold ${on ? 'bg-crm-blue text-white' : 'text-slate-700 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-white/5'}`}
            >
              <Icon size={16} aria-hidden="true" /> {label}
            </button>
          );
        })}
      </div>
      {!kept && (
        <p className="px-1 pt-1.5 text-xs text-slate-600 dark:text-slate-400">
          Your choice is forgotten when you leave. <button type="button" onClick={openCookiePreferencesPanel} className="font-bold text-crm-blue hover:underline">Remember it</button>
        </p>
      )}
    </div>
  );
}
