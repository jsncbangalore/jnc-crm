/** One project: overview with its papers and people, tasks, and work hours. */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Pencil, Plus, Trash2, X } from 'lucide-react';
import { activitiesApi, projectsApi } from '../../services/api';
import { useAllowedPages } from '../../hooks/useAllowedPages';
import { inr, todayLocal } from '../../utils/billTotals';
import { TYPE_LABEL, projectsWord } from '../../utils/business';
import { askConfirm } from '../common/ConfirmDialog';
import { ErrorNote, Field, Loading, control, countOf, dayOf, mainBtn, num, plainBtn, serverMessage, tableBox, tbodyCls, theadCls } from '../inventory/inventoryUi';
import { JoinModal, ProjectFormModal, TaskModal } from './ProjectDialogs';
import { ProjectComponents } from './ProjectComponents';
import { SaveTemplateModal, TemplatesModal } from './ProjectTemplates';
import { ProjectCampaigns } from './ProjectCampaigns';
import { ProjectContent } from './ProjectContent';
import { ProjectFiles } from './ProjectFiles';
import { ProjectMoney } from './ProjectMoney';
import { ProjectSupport } from './ProjectSupport';
import { Card, Nothing, box, heading, iconBtn, late, soft, usePeople } from './workUi';
import { Paper, Progress, ProjectDetail, StatusPill, TASK_STATUS, Task, isLate } from './projectUi';

const TABS = [
  ['overview', 'Overview'], ['components', 'Components'], ['content', 'Content'], ['campaigns', 'Campaigns'], ['tasks', 'Tasks'], ['hours', 'Hours'], ['support', 'Support'], ['money', 'Money'], ['files', 'Files'],
] as const;
const KINDS: Record<Paper['kind'], { label: string; page: string }> = {
  lead: { label: 'Lead', page: 'leads' },
  quotation: { label: 'Quotation', page: 'quotations' },
  order: { label: 'Order', page: 'orders' },
  invoice: { label: 'Invoice', page: 'invoices' },
  bill: { label: 'Supplier bill', page: 'bills' },
};
const DOC_LABEL: Record<string, string> = {
  proforma_invoice: 'Proforma invoice',
  delivery_challan: 'Delivery challan',
  credit_note: 'Credit note',
  purchase_order: 'Purchase order',
};
const LINKABLE: Paper['kind'][] = ['lead', 'quotation', 'order', 'invoice'];

/** Runs a change, then shows the fresh project. Answers false when it failed. */
type Run = (call: () => Promise<unknown>, failed: string) => Promise<boolean>;

export function ProjectView({ id }: { id: string }) {
  const { user, canCreateEdit, hasPage } = useAllowedPages();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const types = useMemo(() => user?.tenant?.businessTypes || [], [user]);

  const [project, setProject] = useState<ProjectDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [edit, setEdit] = useState<ProjectDetail | null>(null);
  const [join, setJoin] = useState<{ id: string; name: string }[] | null>(null);
  const [keep, setKeep] = useState<{ id: string; name: string } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [others, setOthers] = useState<{ id: string; name: string }[]>([]);

  const load = useCallback(async () => {
    try {
      setProject((await projectsApi.get(id)).data);
      setError(null);
    } catch (err) {
      setError(serverMessage(err, 'Could not load the project.'));
    }
  }, [id]);
  useEffect(() => void load(), [load]);

  const run: Run = async (call, failed) => {
    try {
      await call();
      await load();
      return true;
    } catch (err) {
      setError(serverMessage(err, failed));
      return false;
    }
  };

  const back = (
    <Link to="/projects" className="inline-flex items-center gap-1 text-sm font-semibold text-crm-blue hover:underline">
      <ArrowLeft size={15} aria-hidden="true" /> {projectsWord(types)}
    </Link>
  );
  if (!project) {
    return (
      <div className="space-y-4">
        {back}
        {error ? <ErrorNote>{error}</ErrorNote> : <Loading label="Loading project" />}
      </div>
    );
  }

  // Marketing work has no goods, and some companies do not use the inventory
  const goods = project.parts > 0 || (project.type !== 'marketing' && hasPage('inventory'));
  // A project without a kind shows what the company does. Tabs that already hold something always show.
  const kinds = project.type ? [project.type] : types;
  const marketing = kinds.includes('marketing');
  const { counts } = project;
  const shown: Record<string, boolean> = {
    components: goods,
    content: marketing || counts.contents > 0,
    campaigns: marketing || counts.campaigns > 0,
    support: project.type !== 'marketing' || counts.requests + counts.renewals > 0,
    money: project.can.billing,
  };
  const tabs = TABS.filter(([k]) => shown[k] !== false);
  const tab = tabs.find(([k]) => k === params.get('tab'))?.[0] || 'overview';
  const archived = Boolean(project.archivedAt);
  const write = canCreateEdit('daily_activities');
  const canEdit = project.can.edit && write;
  const canRemove = project.can.remove && write;

  const archive = async () => {
    if (!archived) {
      const yes = await askConfirm({ title: `Archive "${project.name}"?`, text: 'It leaves the lists and forms. Nothing is deleted, and you can restore it any time.', yes: 'Archive' });
      if (!yes) return;
    }
    await run(() => (archived ? projectsApi.restore(id) : projectsApi.archive(id)), 'Could not change the project.');
  };
  const remove = async () => {
    const yes = await askConfirm({ title: `Delete "${project.name}"?`, text: 'Its tasks are deleted too. This cannot be undone.', yes: 'Delete', danger: true });
    if (!yes) return;
    try {
      await projectsApi.remove(id);
      navigate('/projects', { replace: true });
    } catch (err) {
      setError(serverMessage(err, 'Could not delete the project.'));
    }
  };
  const openJoin = async () => {
    try {
      setOthers((await projectsApi.options()).data.projects);
      setJoin([{ id, name: project.name }]);
    } catch (err) {
      setError(serverMessage(err, 'Could not load the projects.'));
    }
  };

  return (
    <div className="space-y-4">
      {back}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="flex flex-wrap items-center gap-2 text-xl font-black text-slate-950 dark:text-white">
            <span className="min-w-0 break-words">{project.name}</span>
            <StatusPill status={project.status} archived={archived} />
          </h1>
          <p className={`mt-0.5 text-sm ${soft}`}>{[project.customer?.name, project.type && TYPE_LABEL[project.type]].filter(Boolean).join(' · ')}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canEdit && !archived && <button type="button" onClick={() => setEdit(project)} className={plainBtn}><Pencil size={14} /> Edit</button>}
          {canRemove && !archived && <button type="button" onClick={openJoin} className={plainBtn}>Join with another</button>}
          {canEdit && (project.tasks.length > 0 || project.parts > 0) && <button type="button" onClick={() => setKeep({ id, name: project.name })} className={plainBtn}>Save as template</button>}
          {canEdit && <button type="button" onClick={archive} className={plainBtn}>{archived ? 'Restore' : 'Archive'}</button>}
          {canRemove && <button type="button" onClick={remove} aria-label="Delete project" title="Delete project" className={plainBtn}><Trash2 size={14} className="text-red-700 dark:text-red-300" /></button>}
        </div>
      </div>

      <div role="tablist" aria-label="Project" className="flex gap-1 overflow-x-auto border-b border-slate-200 dark:border-[#2A3042]">
        {tabs.map(([k, l]) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={tab === k}
            onClick={() => {
              setNotice(null);
              setParams(k === 'overview' ? {} : { tab: k }, { replace: true });
            }}
            className={`border-b-2 px-3 py-2 text-sm font-semibold ${tab === k ? 'border-crm-blue text-crm-blue' : 'border-transparent text-slate-700 hover:text-crm-blue dark:text-slate-300'}`}
          >
            {l}
            {k === 'components' && project.parts > 0 && ` (${project.parts})`}
            {k === 'support' && counts.openRequests > 0 && ` (${counts.openRequests})`}
            {k === 'files' && counts.files > 0 && ` (${counts.files})`}
            {k === 'tasks' && project.tasks.length > 0 && ` (${project.tasks.filter((t) => t.status !== 'done').length})`}
          </button>
        ))}
      </div>
      <ErrorNote>{error}</ErrorNote>
      {notice && <p role="status" className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm text-emerald-900 dark:border-emerald-500/40 dark:bg-emerald-500/10 dark:text-emerald-200">{notice}</p>}

      {tab === 'components' && <ProjectComponents projectId={id} projectName={project.name} onCount={load} />}
      {tab === 'content' && <ProjectContent projectId={id} projectName={project.name} write={write && !archived} onChanged={load} />}
      {tab === 'campaigns' && <ProjectCampaigns projectId={id} write={write && !archived} onChanged={load} />}
      {tab === 'support' && <ProjectSupport projectId={id} write={write && !archived} onChanged={load} />}
      {tab === 'money' && <ProjectMoney projectId={id} projectName={project.name} type={project.type || (types.length === 1 ? types[0] : null)} write={write && !archived} onChanged={load} />}
      {tab === 'files' && <ProjectFiles projectId={id} write={write && !archived} onChanged={load} />}
      {tab === 'overview' && <Overview project={project} write={write && !archived} run={run} />}
      {tab === 'tasks' && <Tasks project={project} userId={user?.id || ''} write={write && !archived} types={types} run={run} reload={load} />}
      {tab === 'hours' && <Hours project={project} userId={user?.id || ''} write={write && !archived} run={run} />}

      <ProjectFormModal
        project={edit}
        types={types}
        onClose={() => setEdit(null)}
        onSaved={() => {
          setEdit(null);
          void load();
        }}
      />
      <SaveTemplateModal
        project={keep}
        onClose={() => setKeep(null)}
        onSaved={(message) => {
          setKeep(null);
          setNotice(message);
        }}
      />
      <JoinModal
        group={join}
        others={others}
        onClose={() => setJoin(null)}
        onDone={(kept) => {
          setJoin(null);
          if (kept === id) void load();
          else navigate(`/projects/${kept}`, { replace: true });
        }}
      />
    </div>
  );
}

function Overview({ project, write, run }: { project: ProjectDetail; write: boolean; run: Run }) {
  const { canCreateEdit, hasPage } = useAllowedPages();
  const done = project.tasks.filter((t) => t.status === 'done').length;
  const hours = project.hoursByPerson.reduce((s, h) => s + h.hours, 0);
  const kinds = write ? LINKABLE.filter((k) => hasPage(KINDS[k].page) && canCreateEdit(KINDS[k].page)) : [];
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card label="Tasks done"><Progress done={done} total={project.tasks.length} /></Card>
        <Card label={project.can.seeAll ? 'Hours worked' : 'Your hours'}>{num(hours)}</Card>
        <Card label="Due"><span className={isLate(project.dueDate, project.status, todayLocal()) ? late : ''}>{dayOf(project.dueDate)}</span></Card>
        {project.can.seeAll && <Card label="Budget">{project.budget == null ? '-' : inr(project.budget)}</Card>}
      </div>
      <div className="grid items-start gap-4 lg:grid-cols-3">
        <div className="min-w-0 space-y-4 lg:col-span-2">
          {project.description && (
            <section className={box}>
              <h2 className={heading}>Notes</h2>
              <p className="mt-1 whitespace-pre-wrap break-words text-sm text-slate-800 dark:text-slate-200">{project.description}</p>
            </section>
          )}
          <Papers project={project} kinds={kinds} run={run} />
        </div>
        <div className="space-y-4">
          <section className={box}>
            <h2 className={heading}>Details</h2>
            <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm text-slate-900 dark:text-slate-100">
              <dt className={soft}>In charge</dt>
              <dd>{project.manager?.name || '-'}</dd>
              <dt className={soft}>Start</dt>
              <dd>{dayOf(project.startDate)}</dd>
              <dt className={soft}>Added</dt>
              <dd>{dayOf(project.createdAt)}</dd>
            </dl>
          </section>
          <Team project={project} write={write && project.can.team} run={run} />
        </div>
      </div>
    </div>
  );
}

function Papers({ project, kinds, run }: { project: ProjectDetail; kinds: Paper['kind'][]; run: Run }) {
  const [kind, setKind] = useState<string>(kinds[0] || '');
  const [number, setNumber] = useState('');
  const [busy, setBusy] = useState(false);

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!number.trim()) return;
    setBusy(true);
    if (await run(() => projectsApi.link(project.id, kind, number.trim()), 'Could not add it.')) setNumber('');
    setBusy(false);
  };
  const takeOff = async (d: Paper) => {
    const yes = await askConfirm({ title: `Take ${d.number} off this project?`, text: 'The document itself stays as it is.', yes: 'Take off' });
    if (yes) await run(() => projectsApi.unlink(project.id, d.kind, d.id), 'Could not take it off.');
  };

  return (
    <section className={box}>
      <h2 className={heading}>Papers</h2>
      {project.documents.length ? (
        <div className="mt-2 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className={theadCls}>
              <tr>
                <th className="px-2 py-2">Document</th>
                <th className="px-2 py-2">Name</th>
                <th className="px-2 py-2">Date</th>
                <th className="px-2 py-2 text-right">Amount</th>
                <th className="px-2 py-2">Status</th>
                <th className="w-8"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody className={tbodyCls}>
              {project.documents.map((d) => (
                <tr key={d.kind + d.id}>
                  <td className="px-2 py-2">
                    <Link to={`/${KINDS[d.kind].page}?search=${encodeURIComponent(d.number || d.name)}`} className="whitespace-nowrap font-semibold text-crm-blue hover:underline">{d.number || 'No number'}</Link>
                    <span className={`block text-xs ${soft}`}>{(d.docType && DOC_LABEL[d.docType]) || KINDS[d.kind].label}</span>
                  </td>
                  <td className="px-2 py-2">{d.name}</td>
                  <td className="whitespace-nowrap px-2 py-2">{dayOf(d.date)}</td>
                  <td className="whitespace-nowrap px-2 py-2 text-right tabular-nums">
                    {d.amount == null ? '-' : inr(d.amount)}
                    {d.part && <span className={`block text-xs ${soft}`}>part of the bill</span>}
                  </td>
                  <td className="whitespace-nowrap px-2 py-2"><span className="inline-block first-letter:uppercase">{(d.status || '').replace(/_/g, ' ')}</span></td>
                  <td>
                    {kinds.includes(d.kind) && (
                      <button type="button" onClick={() => takeOff(d)} aria-label={`Take ${d.number} off this project`} className={`${iconBtn} hover:text-red-600`}><X size={14} /></button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className={`mt-2 text-sm ${soft}`}>Nothing yet. Choose this project on a lead, quotation, order, invoice or bill and it shows here.</p>
      )}
      {kinds.length > 0 && (
        <form onSubmit={add} className="mt-3 flex flex-wrap gap-2">
          <select aria-label="Kind of document" value={kind} onChange={(e) => setKind(e.target.value)} className={control}>
            {kinds.map((k) => <option key={k} value={k}>{KINDS[k].label}</option>)}
          </select>
          <input aria-label="Document number" placeholder="Document number" maxLength={60} value={number} onChange={(e) => setNumber(e.target.value)} className={`${control} min-w-36 flex-1`} />
          <button type="submit" disabled={busy || !number.trim()} className={plainBtn}>Add to project</button>
        </form>
      )}
    </section>
  );
}

function Team({ project, write, run }: { project: ProjectDetail; write: boolean; run: Run }) {
  const people = usePeople(write);
  const ids = project.members.map((m) => m.id);
  const save = (next: string[]) => run(() => activitiesApi.assignMembers(project.id, next), 'Could not change the team.');
  return (
    <section className={box}>
      <h2 className={heading}>Team</h2>
      <ul className="mt-2 space-y-1 text-sm text-slate-900 dark:text-slate-100">
        {project.members.map((m) => (
          <li key={m.id} className="flex items-center justify-between gap-2">
            {m.name}
            {write && (
              <button type="button" onClick={() => save(ids.filter((x) => x !== m.id))} aria-label={`Remove ${m.name} from the team`} className={`${iconBtn} hover:text-red-600`}><X size={14} /></button>
            )}
          </li>
        ))}
        {!project.members.length && <li className={soft}>Nobody yet</li>}
      </ul>
      {write && (
        <select aria-label="Add a person" value="" onChange={(e) => e.target.value && save([...ids, e.target.value])} className={`${control} mt-3 w-full`}>
          <option value="">Add a person</option>
          {people.filter((p) => !ids.includes(p.id)).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      )}
    </section>
  );
}

function Tasks({ project, userId, write, types, run, reload }: { project: ProjectDetail; userId: string; write: boolean; types: string[]; run: Run; reload: () => void }) {
  const [templates, setTemplates] = useState(false);
  const people = usePeople(write);
  const [edit, setEdit] = useState<Partial<Task> | null>(null);
  const [show, setShow] = useState('open');
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const today = todayLocal();

  const rows = project.tasks
    .filter((t) => show === 'all' || (t.status !== 'done' && (show === 'open' || t.assigneeId === userId)))
    .sort((a, b) => Number(a.status === 'done') - Number(b.status === 'done') || (a.dueDate || '9999').localeCompare(b.dueDate || '9999'));

  const quickAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || busy) return;
    setBusy(true);
    if (await run(() => projectsApi.addTask(project.id, { title: title.trim() }), 'Could not add the task.')) setTitle('');
    setBusy(false);
  };
  const setStatus = (t: Task, status: string) => run(() => projectsApi.updateTask(project.id, t.id, { status }), 'Could not change the task.');
  const remove = async (t: Task) => {
    const yes = await askConfirm({ title: 'Delete this task?', text: t.title, yes: 'Delete', danger: true });
    if (yes) await run(() => projectsApi.removeTask(project.id, t.id), 'Could not delete the task.');
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {write && (
          <form onSubmit={quickAdd} className="flex min-w-60 flex-1 gap-2">
            <input aria-label="New task" placeholder="New task" maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} className={`${control} min-w-0 flex-1`} />
            <button type="submit" disabled={busy || !title.trim()} className={mainBtn}><Plus size={15} /> Add</button>
            <button
              type="button"
              onClick={() => {
                setEdit({ title });
                setTitle('');
              }}
              className={`${plainBtn} whitespace-nowrap`}
            >
              With details
            </button>
          </form>
        )}
        <select aria-label="Show tasks" value={show} onChange={(e) => setShow(e.target.value)} className={control}>
          <option value="open">Open tasks</option>
          <option value="mine">My open tasks</option>
          <option value="all">All tasks</option>
        </select>
        {write && project.can.edit && <button type="button" onClick={() => setTemplates(true)} className={plainBtn}>Add from template</button>}
      </div>

      {rows.length ? (
        <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 dark:divide-[#2A3042] dark:border-[#2A3042] dark:bg-[#141722] dark:text-slate-100">
          {rows.map((t) => (
            <li key={t.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5">
              <input type="checkbox" disabled={!write} checked={t.status === 'done'} onChange={() => setStatus(t, t.status === 'done' ? 'todo' : 'done')} aria-label={`${t.title} is done`} className="h-4 w-4 shrink-0" />
              <div className="min-w-0 flex-1 basis-48">
                <p className={`break-words font-semibold ${t.status === 'done' ? `line-through ${soft}` : ''}`}>{t.title}</p>
                {t.notes && <p className={`whitespace-pre-wrap break-words text-xs ${soft}`}>{t.notes}</p>}
                <p className={`text-xs ${soft}`}>
                  {t.assignee?.name || 'Nobody yet'}
                  {t.dueDate && <span className={isLate(t.dueDate, t.status, today) ? late : ''}> · Due {dayOf(t.dueDate)}</span>}
                </p>
              </div>
              {write ? (
                <select aria-label={`Status of ${t.title}`} value={t.status} onChange={(e) => setStatus(t, e.target.value)} className={`${control} !py-1`}>
                  {TASK_STATUS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                </select>
              ) : (
                <StatusPill status={t.status} />
              )}
              {write && (
                <span className="flex">
                  <button type="button" onClick={() => setEdit(t)} aria-label={`Edit ${t.title}`} className={`${iconBtn} hover:text-crm-blue`}><Pencil size={14} /></button>
                  {(project.can.team || t.createdById === userId) && (
                    <button type="button" onClick={() => remove(t)} aria-label={`Delete ${t.title}`} className={`${iconBtn} hover:text-red-600`}><Trash2 size={14} /></button>
                  )}
                </span>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <Nothing>{!project.tasks.length ? 'No tasks yet.' : show === 'mine' ? 'You have no open tasks here.' : 'All tasks are done.'}</Nothing>
      )}

      <TemplatesModal
        isOpen={templates}
        types={project.type ? [project.type] : types}
        onClose={() => setTemplates(false)}
        onUse={async (t) => {
          await projectsApi.useTemplate(project.id, t.id);
          setTemplates(false);
          reload();
        }}
      />
      <TaskModal
        projectId={project.id}
        task={edit}
        people={people}
        onClose={() => setEdit(null)}
        onSaved={() => {
          setEdit(null);
          reload();
        }}
      />
    </div>
  );
}

function Hours({ project, userId, write, run }: { project: ProjectDetail; userId: string; write: boolean; run: Run }) {
  const [work, setWork] = useState('');
  const [hours, setHours] = useState('');
  const [paid, setPaid] = useState(true);
  const [busy, setBusy] = useState(false);
  // The same people the server accepts hours from
  const mine = project.members.some((m) => m.id === userId) || project.managerId === userId || project.createdById === userId;
  const closed = ['completed', 'cancelled'].includes(project.status);

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const ok = await run(() => activitiesApi.createEntry(project.id, { workDone: work.trim(), hours: Number(hours), chargeable: paid }), 'Could not add the hours.');
    if (ok) {
      setWork('');
      setHours('');
    }
    setBusy(false);
  };

  return (
    <div className="space-y-4">
      {write && mine && !closed && (
        <form onSubmit={add} className={`${box} flex flex-wrap items-end gap-3`}>
          <div className="min-w-52 flex-1">
            <Field label="What did you do today?"><input maxLength={1000} value={work} onChange={(e) => setWork(e.target.value)} className={`${control} w-full`} /></Field>
          </div>
          <div className="w-24">
            <Field label="Hours"><input type="number" min="0.25" max="24" step="0.25" inputMode="decimal" value={hours} onChange={(e) => setHours(e.target.value)} className={`${control} w-full`} /></Field>
          </div>
          <label className="flex items-center gap-2 py-2 text-sm text-slate-900 dark:text-slate-100"><input type="checkbox" checked={paid} onChange={(e) => setPaid(e.target.checked)} className="h-4 w-4" /> Customer pays</label>
          <button type="submit" disabled={busy || !work.trim() || !(Number(hours) > 0)} className={mainBtn}>Add hours</button>
        </form>
      )}
      {project.can.seeAll && project.hoursByPerson.length > 0 && (
        <p className="text-sm text-slate-800 dark:text-slate-200">
          {project.hoursByPerson.map((h) => `${h.user?.name || 'Former user'}: ${countOf(h.hours, 'hour')}`).join(' · ')}
          <span className={`block text-xs ${soft}`}>The customer pays for {num(project.hoursByPerson.reduce((s, h) => s + h.chargeable, 0))} of {countOf(project.hoursByPerson.reduce((s, h) => s + h.hours, 0), 'hour')}.</span>
        </p>
      )}
      {project.entries.length ? (
        <div className={tableBox}>
          <table className="w-full text-sm">
            <thead className={theadCls}>
              <tr>
                <th className="px-3 py-2.5">Date</th>
                <th className="px-3 py-2.5">Person</th>
                <th className="px-3 py-2.5">Work done</th>
                <th className="px-3 py-2.5 text-right">Hours</th>
                <th className="px-3 py-2.5">Customer pays</th>
              </tr>
            </thead>
            <tbody className={tbodyCls}>
              {project.entries.map((e) => (
                <tr key={e.id}>
                  <td className="whitespace-nowrap px-3 py-2.5 align-top">{dayOf(e.workDate)}</td>
                  <td className="px-3 py-2.5 align-top">{e.user.name}</td>
                  <td className="whitespace-pre-wrap break-words px-3 py-2.5">
                    {e.workDone}
                    {e.request && <span className={`block text-xs ${soft}`}>Support: {e.request.title}</span>}
                    {e.remarks && <span className={`block text-xs ${soft}`}>{e.remarks}</span>}
                  </td>
                  <td className="px-3 py-2.5 text-right align-top tabular-nums">{num(e.hours)}</td>
                  <td className="px-3 py-2.5 align-top">
                    {write && project.can.seeAll ? (
                      <input type="checkbox" checked={e.chargeable} aria-label={`The customer pays for: ${e.workDone}`} onChange={() => run(() => projectsApi.setChargeable(project.id, e.id, !e.chargeable), 'It could not be changed.')} className="h-4 w-4" />
                    ) : e.chargeable ? 'Yes' : 'No'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Nothing>No hours yet.</Nothing>
      )}
      <p className={`text-xs ${soft}`}>
        You can change your own row on the same day in <Link to="/daily-activities" className="font-semibold text-crm-blue hover:underline">Daily Activities</Link>.
      </p>
    </div>
  );
}
