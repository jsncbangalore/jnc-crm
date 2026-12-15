/** Settings: how much the Inventory page shows. */
import React, { useEffect, useState } from 'react';
import { brandingApi } from '../../services/api';
import { ErrorNote, mainBtn, serverMessage } from '../inventory/inventoryUi';

const MODES: [string, string, string][] = [
  ['full', 'Full inventory', 'With codes, prices, GST, suppliers and stock value'],
  ['stock', 'Simple: only keep stock', 'Names and numbers, like a hospital or office store'],
  ['make', 'Simple: keep stock and make products', 'The same, and products made from your materials'],
];

export function InventoryModeSection() {
  const [saved, setSaved] = useState<string | null>(null);
  const [mode, setMode] = useState('full');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    brandingApi
      .inventoryMode()
      .then(({ data }) => {
        setSaved(data.mode);
        setMode(data.mode);
      })
      .catch((err) => setError(serverMessage(err, 'The inventory setting could not be loaded.')));
  }, []);

  const save = async () => {
    setSaving(true);
    setError(null);
    setMessage('');
    try {
      const { data } = await brandingApi.saveInventoryMode(mode);
      setSaved(data.mode);
      setMessage('Saved.');
    } catch (err) {
      setError(serverMessage(err, 'Could not save.'));
    }
    setSaving(false);
  };
  return (
    <section aria-labelledby="inventory-mode-heading" className="card space-y-4">
      <h2 id="inventory-mode-heading" className="text-base font-bold text-slate-900 dark:text-white">How you keep stock</h2>
      <fieldset className="space-y-2">
        <legend className="sr-only">How you keep stock</legend>
        {MODES.map(([key, title, text]) => (
          <label key={key} className="flex cursor-pointer items-start gap-2 text-sm text-slate-900 dark:text-slate-100">
            <input type="radio" name="inventory-mode" className="mt-0.5 h-4 w-4 shrink-0" disabled={saved === null} checked={mode === key} onChange={() => { setMode(key); setMessage(''); }} />
            <span>{title}<span className="block text-xs text-slate-600 dark:text-slate-400">{text}</span></span>
          </label>
        ))}
      </fieldset>
      <p className="text-xs text-slate-600 dark:text-slate-400">Simple hides things and deletes nothing. You can go back at any time. It counts for everyone in the company.</p>
      <ErrorNote>{error}</ErrorNote>
      <div className="flex items-center gap-3">
        <button type="button" onClick={() => void save()} disabled={saving || saved === null || saved === mode} className={mainBtn}>{saving ? 'Saving' : 'Save'}</button>
        <span role="status" className="text-sm text-emerald-700 dark:text-emerald-300">{message}</span>
      </div>
    </section>
  );
}
