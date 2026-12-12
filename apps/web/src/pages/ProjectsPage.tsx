/** Projects: the list, and one project with its overview, tasks and hours. */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Plus, RefreshCw, Search, X } from 'lucide-react';
import { projectsApi } from '../services/api';
import { useAllowedPages } from '../hooks/useAllowedPages';
import { todayLocal } from '../utils/billTotals';
import { TYPE_LABEL, projectsWord } from '../utils/business';
import { JoinModal, ProjectFormModal } from '../components/projects/ProjectDialogs';
import { TemplatesModal } from '../components/projects/ProjectTemplates';
import { MoneyOverview } from '../components/projects/ProjectMoney';
import { ProjectToDo, ToDo, toDoCount } from '../components/projects/ProjectToDo';
import { useTab } from '../components/projects/workUi';
import { ProjectView } from '../components/projects/ProjectView';
import { PROJECT_STATUS, ProjectDetail, ProjectRow, Progress, StatusPill, isLate } from '../components/projects/projectUi';
import { Empty, ErrorNote, Loading, SortHead, control, countOf, dayOf, mainBtn, num, plainBtn, serverMessage, tableBox, tbodyCls, theadCls } from '../components/inventory/inventoryUi';

type Named = { id: string; name: string };
interface ListData {
  projects: ProjectRow[];
  alike: Named[][];
  can: { edit: boolean; remove: boolean; seeAll: boolean; money: boolean };
}

const HIDDEN_KEY = 'crm_projects_not_alike';
const groupKey = (g: Named[]) => g.map((p) => p.id).sort().join('|');
const readHidden = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(HIDDEN_KEY) || '[]');
  } catch {
    return [];
  }
};

export default function ProjectsPage() {
  const { id } = useParams();
  return id ? <ProjectView key={id} id={id} /> : <ProjectList />;
}

function ProjectList() {
  const { user, canCreateEdit } = useAllowedPages();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const types = useMemo(() => user?.tenant?.businessTypes || [], [user]);

  const [data, setData] = useState<ListData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState(() => params.get('search') || '');
  const [form, setForm] = useState<Partial<ProjectDetail> | null>(null);
  const [templates, setTemplates] = useState(false);
  const [template, setTemplate] = useState('');
  const [join, setJoin] = useState<Named[] | null>(null);
  const [hidden, setHidden] = useState(readHidden);

  const toDo = useTab<ToDo>(projectsApi.toDo, 'The list could not be loaded.');
  const [notice, setNotice] = useState('');
  const views = [['', 'All projects'], ['to-do', 'To do'], ...(data?.can.money ? [['money', 'Profit']] : [])];
  const view = views.find(([k]) => k === params.get('view'))?.[0] || '';

  const status = params.get('status') || 'open';
  const sort = params.get('sort') || 'created';
  const dir = params.get('dir') || 'desc';
  const setParam = (change: Record<string, string>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(change)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    setParams(next, { replace: true });
  };

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData((await projectsApi.list()).data);
    } catch (err) {
      setError(serverMessage(err, 'Could not load the projects.'));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => void load(), [load]);

  const today = todayLocal();
  const rows = useMemo(() => {
    const value = (p: ProjectRow): string | number => {
      if (sort === 'name') return p.name.toLowerCase();
      if (sort === 'customer') return (p.customer?.name || '').toLowerCase();
      if (sort === 'due') return p.dueDate || '9999';
      if (sort === 'hours') return p.hours;
      if (sort === 'tasks') return p.tasks ? p.tasksDone / p.tasks : -1;
      return p.createdAt;
    };
    const fits = (p: ProjectRow) => {
      if (status === 'archived') return Boolean(p.archivedAt);
      if (p.archivedAt) return false;
      if (status === 'all') return true;
      if (status === 'open') return !['completed', 'cancelled'].includes(p.status);
      if (status === 'late') return isLate(p.dueDate, p.status, today);
      return p.status === status;
    };
    const words = search.toLowerCase().split(/\s+/).filter(Boolean);
    const found = (p: ProjectRow) => {
      const text = [p.name, p.description, p.customer?.name, p.manager?.name].join(' ').toLowerCase();
      return words.every((w) => text.includes(w));
    };
    const turn = dir === 'desc' ? -1 : 1;
    return (data?.projects || [])
      .filter((p) => fits(p) && found(p))
      .sort((a, b) => (value(a) < value(b) ? -turn : value(a) > value(b) ? turn : 0));
  }, [data, status, search, sort, dir, today]);

  const onSort = (k: string) => setParam({ sort: k, dir: sort === k ? (dir === 'desc' ? 'asc' : 'desc') : k === 'hours' ? 'desc' : 'asc' });
  const canAdd = Boolean(data?.can.edit) && canCreateEdit('daily_activities');
  const alike = (data?.alike || []).filter((g) => !hidden.includes(groupKey(g)));
  const notAlike = (g: Named[]) => {
    const next = [...hidden, groupKey(g)];
    setHidden(next);
    try {
      localStorage.setItem(HIDDEN_KEY, JSON.stringify(next));
    } catch {
      /* private mode: it is asked again next time */
    }
  };
  const closeJoin = () => {
    setJoin(null);
    void load();
  };
  const newButton = (
    <button type="button" onClick={() => { setTemplate(''); setForm({}); }} className={mainBtn}>
      <Plus size={15} /> New project
    </button>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-black text-slate-950 dark:text-white">{projectsWord(types)}</h1>
        <div className="flex gap-2">
          <button type="button" onClick={() => { void load(); void toDo.reload(); }} aria-label="Refresh" className={plainBtn}>
            <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
          </button>
          {canAdd && <button type="button" onClick={() => setTemplates(true)} className={plainBtn}>Templates</button>}
          {canAdd && newButton}
        </div>
      </div>

      <div role="tablist" aria-label="View" className="flex gap-1 overflow-x-auto border-b border-slate-200 dark:border-[#2A3042]">
        {views.map(([k, l]) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={view === k}
            onClick={() => {
              setNotice('');
              setParam({ view: k });
            }}
            className={`whitespace-nowrap border-b-2 px-3 py-2 text-sm font-semibold ${view === k ? 'border-crm-blue text-crm-blue' : 'border-transparent text-slate-700 hover:text-crm-blue dark:text-slate-300'}`}
          >
            {k === '' ? projectsWord(types) : l}
            {k === 'to-do' && toDoCount(toDo.data) > 0 && ` (${toDoCount(toDo.data)})`}
          </button>
        ))}
      </div>

      {view === 'to-do' && <ProjectToDo data={toDo.data} error={toDo.error} notice={notice} onNotice={setNotice} onError={toDo.setError} reload={() => void toDo.reload()} />}
      {view === 'money' && <MoneyOverview />}

      {!view && alike.map((g) => (
        <div key={groupKey(g)} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-100">
          <p>These look like one project: <strong>{g.map((p) => p.name).join(', ')}</strong></p>
          <span className="flex gap-2">
            <button type="button" onClick={() => setJoin(g)} className={plainBtn}>Join them</button>
            <button type="button" onClick={() => notAlike(g)} className={plainBtn}>They are different</button>
          </span>
        </div>
      ))}

      {!view && (<div className="flex flex-wrap gap-2">
        <div className="relative min-w-52 flex-1">
          <Search size={15} aria-hidden="true" className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input aria-label="Search projects" placeholder="Search name, customer or person" value={search} onChange={(e) => setSearch(e.target.value)} className={`${control} w-full !pl-9 !pr-9`} />
          {search && (
            <button type="button" aria-label="Clear search" onClick={() => setSearch('')} className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-500">
              <X size={14} />
            </button>
          )}
        </div>
        <select aria-label="Status" value={status} onChange={(e) => setParam({ status: e.target.value === 'open' ? '' : e.target.value })} className={control}>
          <option value="open">Open projects</option>
          <option value="late">Late</option>
          {PROJECT_STATUS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          <option value="all">All projects</option>
          <option value="archived">Archived</option>
        </select>
      </div>)}

      <ErrorNote>{error}</ErrorNote>
      {!view && !data && loading && <Loading label="Loading projects" />}
      {!view && data && !rows.length && data.projects.length > 0 && <Empty title="No project matches" text="Change the search or the status." />}
      {!view && data && !data.projects.length && (
        <Empty title="No projects yet" text={canAdd ? 'A project keeps its tasks, hours, papers and stock in one place.' : 'You see a project here when someone adds you to it.'}>
          {canAdd && newButton}
        </Empty>
      )}
      {!view && rows.length > 0 && (
        <>
          <div className={`${tableBox} hidden md:block`}>
            <table className="w-full text-sm">
              <thead className={theadCls}>
                <tr>
                  <SortHead k="name" sort={sort} dir={dir} onSort={onSort}>Project</SortHead>
                  <SortHead k="customer" sort={sort} dir={dir} onSort={onSort}>Customer</SortHead>
                  <th className="px-3 py-2.5">Status</th>
                  <SortHead k="tasks" sort={sort} dir={dir} onSort={onSort}>Tasks done</SortHead>
                  <SortHead k="hours" sort={sort} dir={dir} onSort={onSort} right>Hours</SortHead>
                  <SortHead k="due" sort={sort} dir={dir} onSort={onSort}>Due</SortHead>
                  <th className="px-3 py-2.5">In charge</th>
                </tr>
              </thead>
              <tbody className={tbodyCls}>
                {rows.map((p) => (
                  <tr key={p.id} onClick={() => navigate(`/projects/${p.id}`)} className="cursor-pointer hover:bg-slate-50 dark:hover:bg-white/5">
                    <td className="max-w-80 px-3 py-2.5">
                      <Link to={`/projects/${p.id}`} onClick={(e) => e.stopPropagation()} className="break-words font-semibold hover:text-crm-blue">{p.name}</Link>
                      {p.type && types.length !== 1 && <span className="block text-xs text-slate-600 dark:text-slate-400">{TYPE_LABEL[p.type]}</span>}
                    </td>
                    <td className="px-3 py-2.5">{p.customer?.name || '-'}</td>
                    <td className="px-3 py-2.5"><StatusPill status={p.status} archived={Boolean(p.archivedAt)} /></td>
                    <td className="px-3 py-2.5"><Progress done={p.tasksDone} total={p.tasks} /></td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{num(p.hours)}</td>
                    <td className={`whitespace-nowrap px-3 py-2.5 ${isLate(p.dueDate, p.status, today) ? 'font-bold text-red-700 dark:text-red-300' : ''}`}>{dayOf(p.dueDate)}</td>
                    <td className="px-3 py-2.5">{p.manager?.name || '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="space-y-2 md:hidden">
            {rows.map((p) => (
              <li key={p.id}>
                <Link to={`/projects/${p.id}`} className="block space-y-2 rounded-xl border border-slate-200 bg-white p-3 text-sm text-slate-900 dark:border-[#2A3042] dark:bg-[#141722] dark:text-slate-100">
                  <span className="flex items-start justify-between gap-2">
                    <span className="min-w-0 break-words font-semibold">{p.name}</span>
                    <StatusPill status={p.status} archived={Boolean(p.archivedAt)} />
                  </span>
                  {p.customer && <span className="block text-slate-700 dark:text-slate-300">{p.customer.name}</span>}
                  <Progress done={p.tasksDone} total={p.tasks} />
                  <span className="flex justify-between text-xs">
                    <span>{countOf(p.hours, 'hour')}</span>
                    {p.dueDate && <span className={isLate(p.dueDate, p.status, today) ? 'font-bold text-red-700 dark:text-red-300' : ''}>Due {dayOf(p.dueDate)}</span>}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <p className="text-xs text-slate-600 dark:text-slate-400">{countOf(rows.length, 'project')}</p>
        </>
      )}

      <TemplatesModal
        isOpen={templates}
        types={types}
        onClose={() => setTemplates(false)}
        onUse={(t) => {
          setTemplates(false);
          setTemplate(t.id);
          setForm({});
        }}
      />
      <ProjectFormModal project={form} types={types} template={template} onClose={() => setForm(null)} onSaved={(newId) => navigate(`/projects/${newId}`)} />
      <JoinModal group={join} onClose={closeJoin} onDone={closeJoin} />
    </div>
  );
}
