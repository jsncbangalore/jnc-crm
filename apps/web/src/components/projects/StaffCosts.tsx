/** What one hour of each person costs the company. The server answers only administrators and accountants. */
import React, { useState } from 'react';
import { Users } from 'lucide-react';
import { AccessibleModal } from '../common/AccessibleModal';
import { projectsApi } from '../../services/api';
import { inr, round2, todayLocal } from '../../utils/billTotals';
import { ErrorNote, Field, Loading, control, dayOf, mainBtn, plainBtn, serverMessage } from '../inventory/inventoryUi';
import { linkBtn, soft, useTab } from './workUi';

interface StaffCost {
  id: string;
  name: string;
  perHour: number | null;
  costs: { fromDay: string; perHour: number }[];
}

export function StaffCostsModal({ onClose }: { onClose: () => void }) {
  const { data, error, setError, change } = useTab<StaffCost[]>(projectsApi.staffCosts, 'The costs could not be loaded.');
  const [open, setOpen] = useState<string | null>(null);
  const [perHour, setPerHour] = useState('');
  const [fromDay, setFromDay] = useState(todayLocal());
  const [salary, setSalary] = useState('');
  const [busy, setBusy] = useState(false);

  const start = (p: StaffCost) => {
    setOpen(p.id);
    setPerHour(p.perHour == null ? '' : String(p.perHour));
    setFromDay(todayLocal());
    setSalary('');
    setError(null);
  };
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (perHour === '' || !(Number(perHour) >= 0)) return setError('Enter the cost per hour.');
    if (!fromDay) return setError('Enter the day.');
    setBusy(true);
    if (await change(() => projectsApi.saveStaffCost({ userId: open!, perHour: round2(Number(perHour)), fromDay }), 'It could not be saved.')) setOpen(null);
    setBusy(false);
  };
  const remove = async (userId: string, day: string) => {
    try {
      await change(() => projectsApi.saveStaffCost({ userId, perHour: null, fromDay: day }), 'It could not be removed.');
    } catch (err) {
      setError(serverMessage(err, 'It could not be removed.'));
    }
  };

  return (
    <AccessibleModal isOpen onClose={onClose} title="Cost per hour" subtitle="Only administrators and accountants see this" icon={<Users size={20} />} maxWidth="max-w-xl">
      <div className="space-y-3 p-4 sm:p-5">
        <ErrorNote>{error}</ErrorNote>
        {!data && !error && <Loading label="Loading" />}
        <ul className="divide-y divide-slate-200 text-sm text-slate-900 dark:divide-[#2A3042] dark:text-slate-100">
          {data?.map((p) => (
            <li key={p.id} className="space-y-3 py-2.5">
              <div className="flex items-center justify-between gap-3">
                <span className="min-w-0 break-words font-semibold">{p.name}</span>
                <span className="flex items-center gap-3">
                  <span className="tabular-nums">{p.perHour == null ? <span className={soft}>Not set</span> : `${inr(p.perHour)} an hour`}</span>
                  <button type="button" onClick={() => (open === p.id ? setOpen(null) : start(p))} aria-expanded={open === p.id} className={linkBtn}>{open === p.id ? 'Close' : 'Change'}</button>
                </span>
              </div>
              {open === p.id && (
                <form onSubmit={save} className="space-y-3 rounded-lg border border-slate-200 p-3 dark:border-[#2A3042]">
                  <div className="grid gap-3 sm:grid-cols-3">
                    <Field label="Monthly salary (₹)" hint="Optional. Divided by 200 hours.">
                      <input
                        type="number" min="0" inputMode="decimal" value={salary}
                        onChange={(e) => {
                          setSalary(e.target.value);
                          if (Number(e.target.value) > 0) setPerHour(String(round2(Number(e.target.value) / 200)));
                        }}
                        className={`${control} w-full`}
                      />
                    </Field>
                    <Field label="Cost per hour (₹)"><input type="number" min="0" step="0.01" inputMode="decimal" value={perHour} onChange={(e) => setPerHour(e.target.value)} className={`${control} w-full`} /></Field>
                    <Field label="From"><input type="date" value={fromDay} onChange={(e) => setFromDay(e.target.value)} className={`${control} w-full`} /></Field>
                  </div>
                  <p className={`text-xs ${soft}`}>Work before this day keeps the older cost. The first cost also counts for all work before it.</p>
                  {p.costs.length > 0 && (
                    <ul className="space-y-1 text-xs">
                      {p.costs.map((c) => (
                        <li key={c.fromDay} className="flex items-center justify-between gap-2">
                          <span>From {dayOf(c.fromDay)}: {inr(c.perHour)}</span>
                          <button type="button" onClick={() => void remove(p.id, c.fromDay)} className="font-semibold text-red-700 hover:underline dark:text-red-300">Remove</button>
                        </li>
                      ))}
                    </ul>
                  )}
                  <button type="submit" disabled={busy} className={mainBtn}>{busy ? 'Please wait' : 'Save'}</button>
                </form>
              )}
            </li>
          ))}
        </ul>
        <div className="flex justify-end border-t border-slate-200 pt-4 dark:border-[#2A3042]"><button type="button" onClick={onClose} className={plainBtn}>Close</button></div>
      </div>
    </AccessibleModal>
  );
}
