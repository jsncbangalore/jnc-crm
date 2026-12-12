/** Pieces shared by the Money, Support, Content, Campaigns and Files tabs. */
import React, { useCallback, useEffect, useState } from 'react';
import { AccessibleModal } from '../common/AccessibleModal';
import { projectsApi } from '../../services/api';
import { ErrorNote, mainBtn, plainBtn, serverMessage } from '../inventory/inventoryUi';
import { Person } from './projectUi';

export const box = 'rounded-xl border border-slate-200 bg-white p-4 dark:border-[#2A3042] dark:bg-[#141722]';
export const heading = 'text-sm font-bold text-slate-900 dark:text-white';
export const soft = 'text-slate-600 dark:text-slate-400';
export const late = 'font-bold text-red-700 dark:text-red-300';
export const iconBtn = 'p-1.5 text-slate-600 dark:text-slate-300';
export const linkBtn = 'font-semibold text-crm-blue hover:underline disabled:opacity-50';

export const Card = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div className={`${box} !p-3`}>
    <p className={`text-xs ${soft}`}>{label}</p>
    <div className="mt-1 text-base font-bold text-slate-900 dark:text-white">{children}</div>
  </div>
);

export const Nothing = ({ children }: { children: React.ReactNode }) => (
  <p className={`rounded-xl border border-dashed border-slate-300 px-4 py-10 text-center text-sm dark:border-[#2A3042] ${soft}`}>{children}</p>
);

export const Saved = ({ children }: { children: React.ReactNode }) =>
  children ? (
    <p role="status" className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm text-emerald-900 dark:border-emerald-500/40 dark:bg-emerald-500/10 dark:text-emerald-200">{children}</p>
  ) : null;

const TONE = {
  grey: 'bg-slate-200 text-slate-800 dark:bg-slate-500/20 dark:text-slate-200',
  green: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300',
  blue: 'bg-blue-100 text-blue-800 dark:bg-blue-500/20 dark:text-blue-200',
  amber: 'bg-amber-100 text-amber-900 dark:bg-amber-500/15 dark:text-amber-300',
  red: 'bg-red-100 text-red-800 dark:bg-red-500/20 dark:text-red-300',
};
export type Tone = keyof typeof TONE;
export const Pill = ({ tone, children }: { tone: Tone; children: React.ReactNode }) => (
  <span className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-bold ${TONE[tone]}`}>{children}</span>
);

/** Loads once, and again with reload(). change() runs a call and then loads again; it answers false when the call failed. */
export function useTab<T>(call: () => Promise<{ data: T }>, failed: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(async () => {
    try {
      setData((await call()).data);
      setError(null);
    } catch (err) {
      setError(serverMessage(err, failed));
    }
  }, [call, failed]);
  useEffect(() => void reload(), [reload]);
  const change = async (run: () => Promise<unknown>, message: string) => {
    try {
      await run();
      await reload();
      return true;
    } catch (err) {
      setError(serverMessage(err, message));
      return false;
    }
  };
  return { data, error, setError, reload, change };
}

/** People who can get a task, a support request or a post */
export function usePeople(wanted: boolean) {
  const [people, setPeople] = useState<Person[]>([]);
  useEffect(() => {
    if (!wanted) return;
    projectsApi.people().then((r) => setPeople(r.data)).catch(() => setPeople([]));
  }, [wanted]);
  return people;
}

/** A form in a window. onSave answers a text when something is missing; a failed call shows the server's reason. */
export function FormModal({ title, icon, label = 'Save', dirty = false, disabled, width = 'max-w-lg', onSave, onClose, children }: {
  title: string;
  icon?: React.ReactNode;
  label?: string;
  dirty?: boolean;
  disabled?: boolean;
  width?: string;
  onSave: () => Promise<string | void>;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const problem = await onSave();
      if (problem) setError(problem);
    } catch (err) {
      setError(serverMessage(err, 'This could not be saved.'));
    }
    setSaving(false);
  };
  return (
    <AccessibleModal isOpen onClose={onClose} isDirty={dirty} title={title} icon={icon} maxWidth={width}>
      <form onSubmit={save} noValidate className="space-y-4 p-4 sm:p-5">
        <ErrorNote>{error}</ErrorNote>
        {children}
        <div className="flex justify-end gap-2 border-t border-slate-200 pt-4 dark:border-[#2A3042]">
          <button type="button" onClick={onClose} className={plainBtn}>Cancel</button>
          <button type="submit" disabled={saving || disabled} className={mainBtn}>{saving ? 'Please wait' : label}</button>
        </div>
      </form>
    </AccessibleModal>
  );
}

/** Form values that remember whether something was typed */
export function useForm<T extends object>(start: T) {
  const [form, setForm] = useState(start);
  const [dirty, setDirty] = useState(false);
  const set = (change: Partial<T>) => {
    setForm((f) => ({ ...f, ...change }));
    setDirty(true);
  };
  return { form, set, dirty };
}

/** "2026-12" and the months around it */
export const monthOf = (day: string) => day.slice(0, 7);
export const moveMonth = (month: string, by: number) => {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7);
};
export const monthName = (month: string) => new Date(`${month}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });
export const daysUntil = (today: string, day: string) => Math.round((Date.parse(day) - Date.parse(today)) / 86400000);
