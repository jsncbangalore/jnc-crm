/** Project templates: ready-made ones and the company's own. */
import React, { useCallback, useEffect, useState } from 'react';
import { LayoutTemplate, Plus, X } from 'lucide-react';
import { AccessibleModal } from '../common/AccessibleModal';
import { askConfirm } from '../common/ConfirmDialog';
import { projectsApi } from '../../services/api';
import { BUSINESS_TYPES, TYPE_LABEL } from '../../utils/business';
import { ErrorNote, Field, Loading, control, countOf, mainBtn, plainBtn, serverMessage } from '../inventory/inventoryUi';
import { FormModal, iconBtn, useForm } from './workUi';

export interface Template {
  id: string;
  name: string;
  type: string | null;
  own: boolean;
  tasks: string[];
  parts: number;
}

export const templateSize = (t: Template) => [t.tasks.length && countOf(t.tasks.length, 'task'), t.parts && countOf(t.parts, 'component')].filter(Boolean).join(', ');

export function useTemplates(open: boolean) {
  const [data, setData] = useState<{ templates: Template[]; canEdit: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      setData((await projectsApi.templates()).data);
      setError(null);
    } catch (err) {
      setError(serverMessage(err, 'The templates could not be loaded.'));
    }
  }, []);
  useEffect(() => {
    if (open) void load();
  }, [open, load]);
  return { templates: data?.templates || null, canEdit: Boolean(data?.canEdit), error, reload: load };
}

/** Ready-made templates only show for the company's kinds of work (none until one is known); its own always show */
export const fitsCompany = (t: Template, types: string[]) => t.own || !t.type || types.includes(t.type);

/** A template written by hand, without a project to copy */
function NewTemplateModal({ types, onClose, onSaved }: { types: string[]; onClose: () => void; onSaved: () => void }) {
  const empty = { title: '', day: '' };
  const { form, set, dirty } = useForm({ name: '', type: types.length === 1 ? types[0] : '', tasks: [empty, empty, empty] });
  const setTask = (n: number, change: Partial<typeof empty>) => set({ tasks: form.tasks.map((t, i) => (i === n ? { ...t, ...change } : t)) });
  const save = async () => {
    const tasks = form.tasks.filter((t) => t.title.trim()).map((t) => ({ title: t.title.trim(), day: t.day === '' ? null : Number(t.day) }));
    if (!form.name.trim()) return 'Enter a name for the template.';
    if (!tasks.length) return 'Enter at least one task.';
    if (tasks.some((t) => t.day !== null && (!Number.isInteger(t.day) || t.day < 0))) return 'Enter the day as a whole number, like 5.';
    await projectsApi.saveTemplate({ name: form.name.trim(), type: form.type, tasks });
    onSaved();
  };
  return (
    <FormModal title="New template" icon={<LayoutTemplate size={20} />} label="Save template" dirty={dirty} onSave={save} onClose={onClose}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Template name"><input maxLength={100} value={form.name} onChange={(e) => set({ name: e.target.value })} className={`${control} w-full`} /></Field>
        <Field label="Kind of work">
          <select value={form.type} onChange={(e) => set({ type: e.target.value })} className={`${control} w-full`}>
            <option value="">Any</option>
            {BUSINESS_TYPES.filter(([k]) => !types.length || types.includes(k)).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </Field>
      </div>
      <fieldset>
        <legend className="text-sm font-semibold text-slate-800 dark:text-slate-200">Tasks</legend>
        <p className="mb-2 text-xs text-slate-600 dark:text-slate-400">Day: how many days after the project starts the task is due. You can leave it empty.</p>
        <ul className="space-y-2">
          {form.tasks.map((t, n) => (
            <li key={n} className="flex items-center gap-2">
              <input aria-label={`Task ${n + 1}`} placeholder={`Task ${n + 1}`} maxLength={200} value={t.title} onChange={(e) => setTask(n, { title: e.target.value })} className={`${control} min-w-0 flex-1`} />
              <input aria-label={`Day of task ${n + 1}`} placeholder="Day" type="number" min="0" max="3650" step="1" inputMode="numeric" value={t.day} onChange={(e) => setTask(n, { day: e.target.value })} className={`${control} w-20`} />
              <button type="button" aria-label={`Remove task ${n + 1}`} disabled={form.tasks.length === 1} onClick={() => set({ tasks: form.tasks.filter((_, i) => i !== n) })} className={iconBtn}><X size={16} /></button>
            </li>
          ))}
        </ul>
        {form.tasks.length < 100 && <button type="button" onClick={() => set({ tasks: [...form.tasks, empty] })} className={`${plainBtn} mt-2`}><Plus size={15} /> Add task</button>}
      </fieldset>
    </FormModal>
  );
}

export function TemplatesModal({ isOpen, types, onClose, onUse }: { isOpen: boolean; types: string[]; onClose: () => void; onUse: (template: Template) => Promise<void> | void }) {
  const { templates, canEdit, error: loadError, reload } = useTemplates(isOpen);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [all, setAll] = useState(false);
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    setError(null);
    setBusy(false);
    setAll(false);
    setAdding(false);
  }, [isOpen]);
  if (!isOpen) return null;
  if (adding) return <NewTemplateModal types={types} onClose={() => setAdding(false)} onSaved={() => { setAdding(false); void reload(); }} />;

  const use = async (t: Template) => {
    setBusy(true);
    setError(null);
    try {
      await onUse(t);
    } catch (err) {
      setError(serverMessage(err, 'The template could not be used.'));
    }
    setBusy(false);
  };
  const remove = async (t: Template) => {
    if (!(await askConfirm({ title: `Delete the template "${t.name}"?`, text: 'Projects made from it stay as they are.', yes: 'Delete', danger: true }))) return;
    try {
      await projectsApi.removeTemplate(t.id);
      await reload();
    } catch (err) {
      setError(serverMessage(err, 'The template could not be deleted.'));
    }
  };
  const fitting = templates?.filter((t) => all || fitsCompany(t, types)) || [];
  const hidden = (templates?.length || 0) - fitting.length;

  return (
    <AccessibleModal isOpen onClose={onClose} title="Templates" icon={<LayoutTemplate size={20} />}>
      <div className="space-y-5 p-4 sm:p-5">
        <ErrorNote>{error || loadError}</ErrorNote>
        {!templates && !loadError && <Loading label="Loading templates" />}
        {([['Your templates', fitting.filter((t) => t.own)], ['Ready-made', fitting.filter((t) => !t.own)]] as [string, Template[]][]).map(([title, list]) =>
          templates ? (
            <section key={title}>
              <div className="mb-2 flex items-center justify-between gap-3">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">{title}</h3>
                {title === 'Your templates' && canEdit && <button type="button" onClick={() => setAdding(true)} className={plainBtn}><Plus size={15} /> New template</button>}
              </div>
              {list.length ? (
                <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200 text-sm text-slate-900 dark:divide-[#2A3042] dark:border-[#2A3042] dark:text-slate-100">
                  {list.map((t) => (
                    <li key={t.id} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-3 py-2.5">
                      <div className="min-w-0 flex-1 basis-52">
                        <p className="break-words font-semibold">{t.name}</p>
                        <p className="text-xs text-slate-600 dark:text-slate-400">{[t.type && TYPE_LABEL[t.type], templateSize(t)].filter(Boolean).join(' · ')}</p>
                        {t.tasks.length > 0 && (
                          <details className="mt-1 text-xs">
                            <summary className="cursor-pointer font-semibold text-crm-blue">See the tasks</summary>
                            <ol className="mt-1 list-decimal space-y-0.5 pl-5">{t.tasks.map((x, n) => <li key={n}>{x}</li>)}</ol>
                          </details>
                        )}
                      </div>
                      <div className="flex gap-2">
                        {t.own && canEdit && <button type="button" onClick={() => void remove(t)} className={plainBtn}>Delete</button>}
                        <button type="button" disabled={busy} onClick={() => void use(t)} aria-label={`Use ${t.name}`} className={plainBtn}>Use</button>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-slate-700 dark:text-slate-300">{title === 'Your templates' ? 'None yet. Add one here, or open a project and choose "Save as template".' : 'Choose what your company does in Settings, and the templates for your work show here.'}</p>
              )}
            </section>
          ) : null,
        )}
        {hidden > 0 && <button type="button" onClick={() => setAll(true)} className="text-sm font-semibold text-crm-blue hover:underline">Show templates for other kinds of work</button>}
      </div>
    </AccessibleModal>
  );
}

export function SaveTemplateModal({ project, onClose, onSaved }: { project: { id: string; name: string } | null; onClose: () => void; onSaved: (message: string) => void }) {
  const [name, setName] = useState('');
  const [replace, setReplace] = useState(false);
  const [taken, setTaken] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!project) return;
    setName(project.name.slice(0, 100));
    setReplace(false);
    setTaken(false);
    setError(null);
    setSaving(false);
  }, [project]);
  if (!project) return null;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return setError('Enter a name for the template.');
    setSaving(true);
    setError(null);
    try {
      const { data } = await projectsApi.saveTemplate({ projectId: project.id, name: name.trim(), replace });
      onSaved(`Template "${data.name}" saved. Choose it when you add a new project.`);
    } catch (err) {
      const message = serverMessage(err, 'The template could not be saved.');
      setTaken(message.includes('already exists'));
      setError(message);
      setSaving(false);
    }
  };
  return (
    <AccessibleModal isOpen onClose={onClose} title="Save as template" icon={<LayoutTemplate size={20} />} maxWidth="max-w-md">
      <form onSubmit={save} noValidate className="space-y-4 p-4 sm:p-5">
        <ErrorNote>{error}</ErrorNote>
        <Field label="Template name" hint="Keeps the tasks, their days and the components. People, the customer and stock are not kept.">
          <input maxLength={100} value={name} onChange={(e) => setName(e.target.value)} className={`${control} w-full`} />
        </Field>
        {taken && (
          <label className="flex items-center gap-2 text-sm text-slate-900 dark:text-slate-100"><input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} /> Replace the old one</label>
        )}
        <div className="flex justify-end gap-2 border-t border-slate-200 pt-4 dark:border-[#2A3042]">
          <button type="button" onClick={onClose} className={plainBtn}>Cancel</button>
          <button type="submit" disabled={saving} className={mainBtn}>{saving ? 'Saving' : 'Save template'}</button>
        </div>
      </form>
    </AccessibleModal>
  );
}
