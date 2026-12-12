/** Forms of the Projects page: add or edit a project, edit a task, join two projects. */
import React, { useEffect, useState } from 'react';
import { FolderKanban, ListChecks, Merge } from 'lucide-react';
import { AccessibleModal } from '../common/AccessibleModal';
import CustomerSelectWithModal from '../common/CustomerSelectWithModal';
import { projectsApi } from '../../services/api';
import { BUSINESS_TYPES } from '../../utils/business';
import { ErrorNote, Field, control, mainBtn, plainBtn, serverMessage } from '../inventory/inventoryUi';
import { fitsCompany, templateSize, useTemplates } from './ProjectTemplates';
import { PROJECT_STATUS, Person, ProjectDetail, TASK_STATUS, Task } from './projectUi';

const full = `${control} w-full`;
const Buttons = ({ saving, label, onClose }: { saving: boolean; label: string; onClose: () => void }) => (
  <div className="flex justify-end gap-2 border-t border-slate-200 pt-4 dark:border-[#2A3042]">
    <button type="button" onClick={onClose} className={plainBtn}>Cancel</button>
    <button type="submit" disabled={saving} className={mainBtn}>{saving ? 'Saving' : label}</button>
  </div>
);

export function ProjectFormModal({ project, types, template = '', onClose, onSaved }: { project: Partial<ProjectDetail> | null; types: string[]; /** Chosen before the form opened */ template?: string; onClose: () => void; onSaved: (id: string) => void }) {
  const [form, setForm] = useState({ name: '', description: '', status: 'active', type: '', customerId: '', managerId: '', startDate: '', dueDate: '', budget: '' });
  const [templateId, setTemplateId] = useState('');
  const { templates } = useTemplates(Boolean(project && !project.id));
  const [people, setPeople] = useState<Person[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [all, setAll] = useState(false);
  const set = (change: Partial<typeof form>) => {
    setForm((f) => ({ ...f, ...change }));
    setDirty(true);
  };

  useEffect(() => {
    if (!project) return;
    setForm({
      name: project.name || '',
      description: project.description || '',
      status: project.status || 'active',
      type: project.type || (!project.id && types.length === 1 ? types[0] : ''),
      customerId: project.customerId || '',
      managerId: project.managerId || '',
      startDate: project.startDate || '',
      dueDate: project.dueDate || '',
      budget: project.budget == null ? '' : String(project.budget),
    });
    setTemplateId(template);
    setAll(false);
    setError(null);
    setSaving(false);
    setDirty(false);
    projectsApi.people().then((r) => setPeople(r.data)).catch(() => setPeople([]));
    // The form starts again only when it is opened for another project
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project]);

  const chosen = templates?.find((t) => t.id === templateId);
  // The project takes the kind of work of its template
  useEffect(() => {
    if (chosen?.type) setForm((f) => ({ ...f, type: chosen.type as string }));
  }, [chosen?.id, chosen?.type]);

  if (!project) return null;
  const offered = templates?.filter((t) => all || t.id === templateId || fitsCompany(t, form.type ? [form.type] : types)) || [];
  const more = (templates?.length || 0) > offered.length;
  const pickType = (type: string) => {
    set({ type });
    if (chosen?.type && chosen.type !== type) setTemplateId('');
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) return setError('Enter the project name.');
    if (form.startDate && form.dueDate && form.dueDate < form.startDate) return setError('The due date is before the start date.');
    setSaving(true);
    setError(null);
    try {
      const body = { ...form, name: form.name.trim(), budget: form.budget === '' ? null : Number(form.budget) };
      const { data } = project.id ? await projectsApi.update(project.id, body) : await projectsApi.create({ ...body, ...(templateId ? { templateId } : {}) });
      onSaved(data.id);
    } catch (err) {
      setError(serverMessage(err, 'Could not save the project.'));
      setSaving(false);
    }
  };

  return (
    <AccessibleModal isOpen onClose={onClose} isDirty={dirty} title={project.id ? 'Edit project' : 'New project'} icon={<FolderKanban size={20} />}>
      <form onSubmit={save} noValidate className="space-y-4 p-4 sm:p-5">
        <ErrorNote>{error}</ErrorNote>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Project name" wide>
            <input maxLength={120} value={form.name} onChange={(e) => set({ name: e.target.value })} className={full} />
          </Field>
          <Field label="Kind of work" wide>
            <select value={form.type} onChange={(e) => pickType(e.target.value)} className={full}>
              <option value="">Not chosen</option>
              {BUSINESS_TYPES.filter(([k]) => !types.length || types.includes(k) || k === form.type).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </Field>
          {!project.id && templates && (
            <div className="sm:col-span-2">
            <Field label="Start from a template" hint={chosen ? `Adds ${templateSize(chosen)}. Due dates count from the start date${form.startDate ? '' : ', or from today'}.` : !form.type && !types.length && !all ? 'Choose the kind of work first to see the ready-made templates for it.' : 'Optional. Fills in the usual tasks for you.'} wide>
              <select value={templateId} onChange={(e) => { setTemplateId(e.target.value); setDirty(true); }} className={full}>
                <option value="">No template</option>
                {([['Your templates', true], ['Ready-made', false]] as const).map(([label, own]) => {
                  const list = offered.filter((t) => t.own === own);
                  return list.length ? <optgroup key={label} label={label}>{list.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</optgroup> : null;
                })}
              </select>
            </Field>
            {more && <button type="button" onClick={() => setAll(true)} className="mt-1 text-xs font-semibold text-crm-blue hover:underline">Show templates for other kinds of work</button>}
            </div>
          )}
          <div className="sm:col-span-2">
            <CustomerSelectWithModal label="Customer (optional)" required={false} selectedCustomerId={form.customerId || null} onSelectCustomer={(c) => set({ customerId: c.id })} />
            {form.customerId && (
              <button type="button" onClick={() => set({ customerId: '' })} className="mt-1 text-xs font-semibold text-crm-blue hover:underline">Remove customer</button>
            )}
          </div>
          <Field label="Status">
            <select value={form.status} onChange={(e) => set({ status: e.target.value })} className={full}>
              {PROJECT_STATUS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </Field>
          <Field label="In charge">
            <select value={form.managerId} onChange={(e) => set({ managerId: e.target.value })} className={full}>
              <option value="">Nobody yet</option>
              {form.managerId && !people.some((p) => p.id === form.managerId) && <option value={form.managerId}>{project.manager?.name || 'Former user'}</option>}
              {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </Field>
          <Field label="Budget (₹)" hint="Only managers see this.">
            <input type="number" min="0" step="any" inputMode="decimal" value={form.budget} onChange={(e) => set({ budget: e.target.value })} className={full} />
          </Field>
          <Field label="Start date">
            <input type="date" value={form.startDate} onChange={(e) => set({ startDate: e.target.value })} className={full} />
          </Field>
          <Field label="Due date">
            <input type="date" value={form.dueDate} onChange={(e) => set({ dueDate: e.target.value })} className={full} />
          </Field>
          <Field label="Notes" wide>
            <textarea rows={3} maxLength={2000} value={form.description} onChange={(e) => set({ description: e.target.value })} className={full} />
          </Field>
        </div>
        <Buttons saving={saving} label={project.id ? 'Save' : 'Add project'} onClose={onClose} />
      </form>
    </AccessibleModal>
  );
}

export function TaskModal({ projectId, task, people, onClose, onSaved }: { projectId: string; task: Partial<Task> | null; people: Person[]; onClose: () => void; onSaved: () => void }) {
  const [form, setForm] = useState({ title: '', notes: '', status: 'todo', assigneeId: '', dueDate: '' });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const set = (change: Partial<typeof form>) => {
    setForm((f) => ({ ...f, ...change }));
    setDirty(true);
  };

  useEffect(() => {
    if (!task) return;
    setForm({ title: task.title || '', notes: task.notes || '', status: task.status || 'todo', assigneeId: task.assigneeId || '', dueDate: task.dueDate || '' });
    setError(null);
    setSaving(false);
    setDirty(false);
  }, [task]);

  if (!task) return null;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.title.trim()) return setError('Enter the task.');
    setSaving(true);
    setError(null);
    try {
      if (task.id) await projectsApi.updateTask(projectId, task.id, form);
      else await projectsApi.addTask(projectId, form);
      onSaved();
    } catch (err) {
      setError(serverMessage(err, 'Could not save the task.'));
      setSaving(false);
    }
  };

  return (
    <AccessibleModal isOpen onClose={onClose} isDirty={dirty} title={task.id ? 'Edit task' : 'New task'} icon={<ListChecks size={20} />} maxWidth="max-w-lg">
      <form onSubmit={save} noValidate className="space-y-4 p-4 sm:p-5">
        <ErrorNote>{error}</ErrorNote>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Task" wide>
            <input maxLength={200} value={form.title} onChange={(e) => set({ title: e.target.value })} className={full} />
          </Field>
          <Field label="For">
            <select value={form.assigneeId} onChange={(e) => set({ assigneeId: e.target.value })} className={full}>
              <option value="">Nobody yet</option>
              {form.assigneeId && !people.some((p) => p.id === form.assigneeId) && <option value={form.assigneeId}>{task.assignee?.name || 'Former user'}</option>}
              {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </Field>
          <Field label="Due date">
            <input type="date" value={form.dueDate} onChange={(e) => set({ dueDate: e.target.value })} className={full} />
          </Field>
          <Field label="Status" wide>
            <select value={form.status} onChange={(e) => set({ status: e.target.value })} className={full}>
              {TASK_STATUS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </Field>
          <Field label="Notes" wide>
            <textarea rows={3} maxLength={2000} value={form.notes} onChange={(e) => set({ notes: e.target.value })} className={full} />
          </Field>
        </div>
        <Buttons saving={saving} label={task.id ? 'Save' : 'Add task'} onClose={onClose} />
      </form>
    </AccessibleModal>
  );
}

interface Named {
  id: string;
  name: string;
}

/** `group`: projects to join. `others`: when the group is one project, the ones to choose the second from. */
export function JoinModal({ group, others = [], onClose, onDone }: { group: Named[] | null; others?: Named[]; onClose: () => void; onDone: (keptId: string) => void }) {
  const [second, setSecond] = useState('');
  const [keep, setKeep] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setSecond('');
    setKeep(group?.[0]?.id || '');
    setError(null);
    setSaving(false);
  }, [group]);

  if (!group) return null;
  const extra = others.find((o) => o.id === second);
  const all = extra ? [...group, extra] : group;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (all.length < 2) return setError('Choose the other project.');
    setSaving(true);
    setError(null);
    try {
      for (const p of all) if (p.id !== keep) await projectsApi.merge(p.id, keep);
      onDone(keep);
    } catch (err) {
      setError(serverMessage(err, 'Could not join the projects.'));
      setSaving(false);
    }
  };

  return (
    <AccessibleModal isOpen onClose={onClose} title="Join projects" icon={<Merge size={20} />} maxWidth="max-w-lg">
      <form onSubmit={save} className="space-y-4 p-4 sm:p-5">
        <ErrorNote>{error}</ErrorNote>
        {group.length === 1 && (
          <Field label={`Join "${group[0].name}" with`}>
            <select
              value={second}
              onChange={(e) => {
                setSecond(e.target.value);
                setKeep(group[0].id);
              }}
              className={full}
            >
              <option value="">Choose a project</option>
              {others.filter((o) => o.id !== group[0].id).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
          </Field>
        )}
        {all.length > 1 && (
          <fieldset>
            <legend className="mb-2 text-sm font-semibold text-slate-800 dark:text-slate-200">Which name do you want to keep?</legend>
            <div className="space-y-2">
              {all.map((p) => (
                <label key={p.id} className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 dark:border-[#2A3042] dark:text-slate-100">
                  <input type="radio" name="keep" checked={keep === p.id} onChange={() => setKeep(p.id)} />
                  {p.name}
                </label>
              ))}
            </div>
          </fieldset>
        )}
        <p className="text-sm text-slate-700 dark:text-slate-300">All tasks, hours, papers, bills and stock go to the project you keep. This cannot be undone.</p>
        <Buttons saving={saving} label="Join" onClose={onClose} />
      </form>
    </AccessibleModal>
  );
}
