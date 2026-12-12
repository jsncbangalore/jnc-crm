/** Settings: what the company does, and which menu pages it does not need. */
import React, { useState } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { brandingApi } from '../../services/api';
import { BUSINESS_TYPES, HIDEABLE_PAGES, pagesHiddenFor } from '../../utils/business';
import { ErrorNote, mainBtn, serverMessage } from '../inventory/inventoryUi';

const toggle = (list: string[], key: string, on: boolean) => (on ? [...list.filter((x) => x !== key), key] : list.filter((x) => x !== key));

export function BusinessTypeSection() {
  const { user, updateUser } = useAuth();
  const tenant = user?.tenant;
  const [types, setTypes] = useState<string[]>(tenant?.businessTypes || []);
  const [hidden, setHidden] = useState<string[]>(tenant?.hiddenPages || []);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState<string | null>(null);
  if (!tenant) return null;

  // The pages follow the company type; each one can still be changed by hand after that
  const pickType = (key: string, on: boolean) => {
    const next = toggle(types, key, on);
    setTypes(next);
    setHidden(pagesHiddenFor(next));
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    setMessage('');
    try {
      const { data } = await brandingApi.saveBusiness({ businessTypes: types, hiddenPages: hidden });
      updateUser({ tenant: { ...tenant, businessTypes: data.businessTypes, hiddenPages: data.hiddenPages } });
      setMessage('Saved.');
    } catch (err) {
      setError(serverMessage(err, 'Could not save.'));
    } finally {
      setSaving(false);
    }
  };

  const row = 'flex cursor-pointer items-start gap-2 text-sm text-slate-900 dark:text-slate-100';
  return (
    <section aria-labelledby="business-heading" className="card space-y-4">
      <h2 id="business-heading" className="text-base font-bold text-slate-900 dark:text-white">What your company does</h2>
      <div className="grid gap-6 sm:grid-cols-2">
        <fieldset className="space-y-2">
          <legend className="mb-2 text-sm font-semibold text-slate-800 dark:text-slate-200">Choose all that fit</legend>
          {BUSINESS_TYPES.map(([key, title, text]) => (
            <label key={key} className={row}>
              <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0" checked={types.includes(key)} onChange={(e) => pickType(key, e.target.checked)} />
              <span>
                {title}
                <span className="block text-xs text-slate-600 dark:text-slate-400">{text}</span>
              </span>
            </label>
          ))}
        </fieldset>
        <fieldset className="space-y-2">
          <legend className="mb-2 text-sm font-semibold text-slate-800 dark:text-slate-200">Show these pages</legend>
          {HIDEABLE_PAGES.map(([key, title]) => (
            <label key={key} className={row}>
              <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0" checked={!hidden.includes(key)} onChange={(e) => setHidden(toggle(hidden, key, !e.target.checked))} />
              {title}
            </label>
          ))}
          <p className="text-xs text-slate-600 dark:text-slate-400">Hiding a page deletes nothing. You can show it again here.</p>
        </fieldset>
      </div>
      <ErrorNote>{error}</ErrorNote>
      <div className="flex items-center gap-3">
        <button type="button" onClick={save} disabled={saving} className={mainBtn}>{saving ? 'Saving' : 'Save'}</button>
        <span role="status" className="text-sm text-emerald-700 dark:text-emerald-300">{message}</span>
      </div>
    </section>
  );
}
