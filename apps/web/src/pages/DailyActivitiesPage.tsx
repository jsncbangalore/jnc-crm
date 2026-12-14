import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  FolderOpen, Plus, Trash2, X, ChevronRight, ChevronLeft, ChevronDown, FileSpreadsheet, Calendar, User,
  Activity, ArrowLeft, Download, Eye, UserPlus, Users, Lock, Pencil, Check,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { usePopup } from '../contexts/PopupContext';
import { useAllowedPages } from '../hooks/useAllowedPages';
import { activitiesApi } from '../services/api';
import { normalizeRole } from '../config/roles-permissions';
import { format } from 'date-fns';
import * as XLSX from 'xlsx';
import { ErrorStateCard, parseApiError } from '../components/common/ErrorStateCard';
import TableSearch, { matchesSearch } from '../components/common/TableSearch';
import PersonFolder from './daily/PersonFolder';
import {
  Person, WorkEntry, MANAGER_ROLES, SEE_EVERYONE, canSeeWork, rankOf, Draft, EMPTY_DRAFT, ENTRY_STATUS, roleLabel, indiaToday, shiftDay, showDay, showLongDay, monthOf, daysInMonth,
  shiftMonth, showMonth, leadingBlanks, WEEKDAYS, fmtHours, apiMessage, draftProblem, draftToPayload,
} from './daily/dailyHelpers';

// ─── Types ──────────────────────────────────────────────────────────────────────


type ProjectAssignment = { id: string; userId: string; user?: Person };

type Project = {
  id: string;
  name: string;
  description?: string;
  status: string;
  createdAt: string;
  createdById?: string | null;
  createdBy?: { id: string; name: string; employeeCode: string; email?: string };
  assignments?: ProjectAssignment[];
  _count?: { dailyLogs: number; workEntries?: number };
  todayEnteredUserIds?: string[];
};

type EarlierUpload = {
  id: string;
  logDate: string;
  fileName?: string;
  taskSummary?: string;
  recordsJson: string;
  uploadedBy?: Person;
};


// ─── Labels & styles ────────────────────────────────────────────────────────────

const PROJECT_STATUS_COLORS: Record<string, string> = {
  planned: 'bg-slate-200 dark:bg-slate-500/20 text-slate-800 dark:text-slate-200',
  cancelled: 'bg-slate-200 dark:bg-slate-500/20 text-slate-800 dark:text-slate-200',
  active: 'bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300',
  completed: 'bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300',
  on_hold: 'bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300',
};



// Same role groups as the server (apps/api/src/activities/activities.service.ts)
const PLATFORM_ROLES = ['platform_super_admin', 'platform_admin'];
const PROJECT_EDIT_ROLES = [...PLATFORM_ROLES, 'administrator', 'sub_administrator', 'project_manager'];
const PROJECT_DELETE_ROLES = [...PLATFORM_ROLES, 'administrator', 'sub_administrator'];


// ─── Page ───────────────────────────────────────────────────────────────────────

export default function DailyActivitiesPage() {
  const { user } = useAuth();
  const { showAlert, showConfirm } = usePopup();
  const { canCreateEdit, canDelete } = useAllowedPages();

  const role = normalizeRole(user?.role);
  const isManager = MANAGER_ROLES.includes(role);
  const seesEveryone = SEE_EVERYONE.includes(role);
  const canEditProjects = PROJECT_EDIT_ROLES.includes(role) && canCreateEdit('daily_activities');
  const canDeleteProjects = PROJECT_DELETE_ROLES.includes(role) && canDelete('daily_activities');
  const canAssign = isManager && canCreateEdit('daily_activities');
  const canWrite = canCreateEdit('daily_activities'); // add / edit your own rows
  const canRemoveOwn = canDelete('daily_activities'); // delete your own rows (today only)

  const [today, setToday] = useState<string>(indiaToday());

  // Projects
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ status?: number; message: string; isNetworkError: boolean } | null>(null);

  // Project folder: calendar month + chosen day
  const [view, setView] = useState<'projects' | 'project' | 'person'>('projects');
  const [tab, setTab] = useState<'people' | 'projects'>('people'); // main page: a folder per person, or project folders
  const [selectedPerson, setSelectedPerson] = useState<Person | null>(null);
  const [peopleSearch, setPeopleSearch] = useState('');
  const [todayByUser, setTodayByUser] = useState<Record<string, number>>({}); // hours entered today, per person (managers)
  const [selectedProject, setSelectedProject] = useState<Project | null>(null);
  const [entries, setEntries] = useState<WorkEntry[]>([]); // rows of the shown month
  const [entriesLoading, setEntriesLoading] = useState(false);
  const [month, setMonth] = useState<string>(monthOf(indiaToday()));
  const [selectedDay, setSelectedDay] = useState<string>(indiaToday());
  const [memberFilter, setMemberFilter] = useState(''); // managers: one person or everyone
  const [dayOpen, setDayOpen] = useState(false); // popup with the chosen day's rows
  const [justSaved, setJustSaved] = useState(false);
  const [projectSearch, setProjectSearch] = useState('');
  const [memberSearch, setMemberSearch] = useState('');
  const [accessUsers, setAccessUsers] = useState<Person[] | null>(null); // everyone whose role can open Daily Activities
  const [addingMemberId, setAddingMemberId] = useState<string | null>(null);
  const [addDraft, setAddDraft] = useState<Draft>(EMPTY_DRAFT);
  const [addSaving, setAddSaving] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<Draft>(EMPTY_DRAFT);
  const [editSaving, setEditSaving] = useState(false);

  // Earlier Excel uploads (read-only)
  const [uploadsOpen, setUploadsOpen] = useState(false);
  const [uploads, setUploads] = useState<EarlierUpload[]>([]);
  const [uploadsLoading, setUploadsLoading] = useState(false);
  const [viewingUpload, setViewingUpload] = useState<EarlierUpload | null>(null);

  // Project modal
  const [projectModal, setProjectModal] = useState(false);
  const [editingProject, setEditingProject] = useState<Project | null>(null);
  const [projectForm, setProjectForm] = useState({ name: '', description: '', status: 'active' });
  const [savingProject, setSavingProject] = useState(false);

  // Assign modal
  const [assignModal, setAssignModal] = useState(false);
  const [assigningProject, setAssigningProject] = useState<Project | null>(null);
  const [assignableUsers, setAssignableUsers] = useState<Person[]>([]);
  const [selectedMemberIds, setSelectedMemberIds] = useState<string[]>([]);
  const [savingAssignments, setSavingAssignments] = useState(false);

  // Member work modal (managers)
  const [memberModal, setMemberModal] = useState<{ member: Person; rows: WorkEntry[]; loading: boolean } | null>(null);

  // ─── Loading ──────────────────────────────────────────────────────────────────

  const fetchProjects = async () => {
    setLoading(true);
    try {
      const res = await activitiesApi.listProjects();
      const list: Project[] = res.data || [];
      setProjects(list);
      setError(null);
      // keep the open project's members / counts current (e.g. after assigning members)
      setSelectedProject((cur) => (cur ? list.find((p) => p.id === cur.id) || cur : cur));
      return list;
    } catch (err: any) {
      setError(parseApiError(err));
      setProjects([]);
      return [];
    } finally {
      setLoading(false);
    }
  };

  const fetchEntries = async (projectId: string, m = month, who = memberFilter) => {
    setEntriesLoading(true);
    try {
      const last = `${m}-${String(daysInMonth(m)).padStart(2, '0')}`;
      const res = await activitiesApi.listEntries({
        projectId,
        from: `${m}-01`,
        to: last < today ? last : today,
        userId: who || undefined,
      });
      if (res.data?.today) setToday(res.data.today);
      setEntries(res.data?.entries || []);
    } catch (err: any) {
      setEntries([]);
      showAlert(apiMessage(err, 'Could not load entries.'), 'Error', 'error');
    } finally {
      setEntriesLoading(false);
    }
  };

  const fetchUploads = async (projectId: string) => {
    setUploadsLoading(true);
    try {
      const res = await activitiesApi.listLogs(projectId);
      setUploads(res.data || []);
    } catch {
      setUploads([]);
    } finally {
      setUploadsLoading(false);
    }
  };

  useEffect(() => {
    fetchProjects();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!isManager || accessUsers !== null) return;
    activitiesApi.getAssignableUsers()
      .then((res) => setAccessUsers(res.data || []))
      .catch(() => setAccessUsers([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isManager, accessUsers]);

  /** Hours entered today per person (managers see the people below them, others only themselves). */
  const fetchTodayByUser = async () => {
    try {
      const res = await activitiesApi.listEntries({ from: today, to: today });
      const out: Record<string, number> = {};
      for (const e of (res.data?.entries || []) as WorkEntry[]) out[e.userId] = (out[e.userId] || 0) + Number(e.hours || 0);
      setTodayByUser(out);
    } catch {
      setTodayByUser({});
    }
  };
  useEffect(() => {
    if (view === 'projects') fetchTodayByUser();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, today]);

  // Opened from the top search bar: ?project=<id> opens that folder, &member=<userId> shows that person's work
  const [searchParams, setSearchParams] = useSearchParams();
  useEffect(() => {
    const pid = searchParams.get('project');
    const member = searchParams.get('member');
    const personId = searchParams.get('person');
    if (personId) {
      const person = personId === user?.id ? me : (accessUsers || []).find((u) => u.id === personId);
      if (!person) {
        if (isManager && accessUsers === null) return; // wait until the people are loaded
      } else {
        openPerson(person);
      }
      const next = new URLSearchParams(searchParams);
      next.delete('person');
      setSearchParams(next, { replace: true });
      return;
    }
    if (!pid && member === null) return;
    if (pid) {
      const p = projects.find((x) => x.id === pid);
      if (!p) return; // wait until the projects are loaded
      const who = member && isManager && (p.assignments || []).some((a) => a.userId === member) ? member : '';
      openProject(p, who);
    }
    const next = new URLSearchParams(searchParams);
    next.delete('project');
    next.delete('member');
    setSearchParams(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, projects, accessUsers]);

  // ─── People folders (one per person with Daily Activities access) ─────────────

  const me: Person | null = user
    ? { id: user.id, name: user.name || user.email || 'Me', employeeCode: (user as any).employeeCode || '', role: user.role, email: user.email }
    : null;

  const openPerson = (p: Person) => {
    setSelectedPerson(p);
    setView('person');
    window.scrollTo({ top: 0 });
  };

  const closePerson = () => {
    setSelectedPerson(null);
    setView('projects');
    setTab('people');
  };

  // Your own folder first, then the people below you from the highest role to the lowest (the server sends only those)
  const people: Person[] = useMemo(() => {
    if (!isManager) return me ? [me] : [];
    const list = [...(accessUsers || [])];
    if (me && !list.some((u) => u.id === me.id)) list.push(me);
    return list.sort((a, b) => Number(b.id === user?.id) - Number(a.id === user?.id) || rankOf(b.role) - rankOf(a.role) || (a.name || '').localeCompare(b.name || ''));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isManager, accessUsers, user?.id]);
  const shownPeople = people.filter((p) => matchesSearch({ name: p.name, email: p.email, code: p.employeeCode, role: roleLabel(p.role) }, peopleSearch));

  // ─── Who can enter work in which project ──────────────────────────────────────

  const isMemberOf = (p: Project) =>
    isManager || p.createdById === user?.id || (p.assignments || []).some((a) => a.userId === user?.id);
  const isClosed = (p: Project) => ['completed', 'cancelled'].includes(p.status);
  const canEnterIn = (p: Project) => canWrite && !isClosed(p) && isMemberOf(p);

  // ─── Entry actions (your own rows, today only: the server enforces both) ───────



  const addEntry = async (projectId: string, d: Draft, onDone: () => void, setBusy: (b: boolean) => void) => {
    const problem = draftProblem(d);
    if (problem) return showAlert(problem, 'Check the row', 'error');
    setBusy(true);
    try {
      await activitiesApi.createEntry(projectId, draftToPayload(d));
      onDone();
      await Promise.all([fetchProjects(), fetchEntries(projectId)]);
    } catch (err: any) {
      showAlert(apiMessage(err, 'Could not add the row.'), 'Error', 'error');
    } finally {
      setBusy(false);
    }
  };

  const startEdit = (e: WorkEntry) => {
    setEditingId(e.id);
    setEditDraft({ workDone: e.workDone, hours: String(e.hours), status: e.status, remarks: e.remarks || '' });
  };

  const saveEdit = async () => {
    if (!editingId) return;
    const problem = draftProblem(editDraft);
    if (problem) return showAlert(problem, 'Check the row', 'error');
    setEditSaving(true);
    try {
      await activitiesApi.updateEntry(editingId, { ...draftToPayload(editDraft), remarks: editDraft.remarks.trim() });
      setEditingId(null);
      if (selectedProject) await fetchEntries(selectedProject.id);
    } catch (err: any) {
      showAlert(apiMessage(err, 'Could not save the row.'), 'Error', 'error');
    } finally {
      setEditSaving(false);
    }
  };

  const removeEntry = (e: WorkEntry) => {
    showConfirm(
      `Delete this row?\n\n"${e.workDone.slice(0, 80)}"`,
      async () => {
        try {
          await activitiesApi.deleteEntry(e.id);
          await Promise.all([fetchProjects(), selectedProject ? fetchEntries(selectedProject.id) : Promise.resolve()]);
        } catch (err: any) {
          showAlert(apiMessage(err, 'Could not delete the row.'), 'Error', 'error');
        }
      },
      'Delete row',
      'Delete',
    );
  };

  const isMineToday = (e: WorkEntry) => e.userId === user?.id && e.workDate === today;

  // ─── Project actions ──────────────────────────────────────────────────────────

  const openProject = (p: Project, who = '') => {
    const m = monthOf(today);
    setSelectedProject(p);
    setMonth(m);
    setSelectedDay(today);
    setMemberFilter(who);
    setMemberSearch('');
    setEntries([]);
    setAddDraft(EMPTY_DRAFT);
    setEditingId(null);
    setUploadsOpen(false);
    setUploads([]);
    setDayOpen(false);
    setView('project');
    fetchEntries(p.id, m, who);
  };

  const backToProjects = () => {
    setDayOpen(false);
    setView('projects');
    setSelectedProject(null);
    setEntries([]);
    setEditingId(null);
  };

  const goToMonth = (m: string) => {
    if (!selectedProject || m > monthOf(today)) return;
    setMonth(m);
    setEditingId(null);
    setDayOpen(false);
    setSelectedDay(m === monthOf(today) ? today : `${m}-01`);
    fetchEntries(selectedProject.id, m);
  };

  const pickDay = (day: string) => {
    if (day > today) return;
    setSelectedDay(day);
    setEditingId(null);
    setDayOpen(true);
  };

  const closeDay = () => {
    setDayOpen(false);
    setEditingId(null);
  };

  const changeMember = (who: string) => {
    setMemberFilter(who);
    if (selectedProject) fetchEntries(selectedProject.id, month, who);
  };

  const openCreateProject = () => {
    setEditingProject(null);
    setProjectForm({ name: '', description: '', status: 'active' });
    setProjectModal(true);
  };

  const openEditProject = (p: Project) => {
    setEditingProject(p);
    setProjectForm({ name: p.name, description: p.description || '', status: p.status });
    setProjectModal(true);
  };

  const saveProject = async () => {
    if (!projectForm.name.trim()) return showAlert('Project name is required.', 'Error', 'error');
    setSavingProject(true);
    try {
      if (editingProject) await activitiesApi.updateProject(editingProject.id, projectForm);
      else await activitiesApi.createProject(projectForm);
      setProjectModal(false);
      await fetchProjects();
    } catch (err: any) {
      showAlert(apiMessage(err, 'Could not save the project.'), 'Error', 'error');
    } finally {
      setSavingProject(false);
    }
  };

  const deleteProject = (p: Project) => {
    showConfirm(
      `Delete project "${p.name}"? Only a project with no hours, papers or stock can be deleted. This cannot be undone.`,
      async () => {
        try {
          await activitiesApi.deleteProject(p.id);
          if (selectedProject?.id === p.id) backToProjects();
          await fetchProjects();
        } catch (err: any) {
          showAlert(apiMessage(err, 'Could not delete the project.'), 'Error', 'error');
        }
      },
      'Delete project',
      'Delete',
    );
  };

  const openAssignModal = async (p: Project) => {
    setAssigningProject(p);
    setSelectedMemberIds((p.assignments || []).map((a) => a.userId));
    setAssignableUsers([]);
    setAssignModal(true);
    try {
      const res = await activitiesApi.getAssignableUsers();
      setAssignableUsers(res.data || []);
      setAccessUsers(res.data || []);
    } catch (err: any) {
      showAlert(apiMessage(err, 'Could not load team members.'), 'Error', 'error');
    }
  };

  const addToProject = async (person: Person) => {
    if (!selectedProject) return;
    setAddingMemberId(person.id);
    try {
      const ids = Array.from(new Set([...(selectedProject.assignments || []).map((a) => a.userId), person.id]));
      await activitiesApi.assignMembers(selectedProject.id, ids);
      await fetchProjects();
    } catch (err: any) {
      showAlert(apiMessage(err, 'Could not add this person to the project.'), 'Error', 'error');
    } finally {
      setAddingMemberId(null);
    }
  };

  const saveAssignments = async () => {
    if (!assigningProject) return;
    setSavingAssignments(true);
    try {
      await activitiesApi.assignMembers(assigningProject.id, selectedMemberIds);
      setAssignModal(false);
      await fetchProjects();
    } catch (err: any) {
      showAlert(apiMessage(err, 'Could not save members.'), 'Error', 'error');
    } finally {
      setSavingAssignments(false);
    }
  };

  const deleteUpload = (u: EarlierUpload) => {
    if (!selectedProject) return;
    showConfirm(
      'Delete this earlier upload? This cannot be undone.',
      async () => {
        try {
          await activitiesApi.deleteLog(selectedProject.id, u.id);
          await fetchUploads(selectedProject.id);
        } catch (err: any) {
          showAlert(apiMessage(err, 'Could not delete the upload.'), 'Error', 'error');
        }
      },
      'Delete upload',
      'Delete',
    );
  };

  const openMemberWork = async (member: Person) => {
    setMemberModal({ member, rows: [], loading: true });
    try {
      const res = await activitiesApi.listEntries({ userId: member.id, from: shiftDay(today, -30), to: today });
      setMemberModal({ member, rows: res.data?.entries || [], loading: false });
    } catch {
      setMemberModal({ member, rows: [], loading: false });
    }
  };

  // ─── Export (read-only report) ────────────────────────────────────────────────

  const exportRows = (rows: WorkEntry[], fileName: string) => {
    if (rows.length === 0) return showAlert('There are no rows to download for these filters.', 'Nothing to download', 'info');
    const data = rows.map((e) => ({
      Date: e.workDate,
      Project: e.project?.name || selectedProject?.name || '',
      Member: e.user?.name || '',
      'Employee Code': e.user?.employeeCode || '',
      'Work done': e.workDone,
      Hours: e.hours,
      Status: ENTRY_STATUS[e.status]?.label || e.status,
      Remarks: e.remarks || '',
    }));
    const ws = XLSX.utils.json_to_sheet(data);
    ws['!cols'] = [{ wch: 11 }, { wch: 22 }, { wch: 20 }, { wch: 14 }, { wch: 60 }, { wch: 7 }, { wch: 12 }, { wch: 30 }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Daily Work');
    XLSX.writeFile(wb, fileName);
  };

  // ─── Derived ──────────────────────────────────────────────────────────────────

  // Rows of the shown month, by day (for the calendar marks and the day list)
  const byDay = useMemo(() => {
    const map = new Map<string, WorkEntry[]>();
    for (const e of entries) {
      const list = map.get(e.workDate) || [];
      list.push(e);
      map.set(e.workDate, list);
    }
    return map;
  }, [entries]);

  const dayRows = byDay.get(selectedDay) || [];
  const dayHours = dayRows.reduce((s, e) => s + (Number(e.hours) || 0), 0);
  const monthHours = entries.reduce((s, e) => s + (Number(e.hours) || 0), 0);
  const selectedIsToday = selectedDay === today;

  // Team panel inside an open folder
  // Everyone whose role gives Daily Activities access, plus anyone already in the project
  const projectMembers = useMemo(() => {
    const assigned = new Set((selectedProject?.assignments || []).map((a) => a.userId));
    const byId = new Map<string, { userId: string; user: Person; assigned: boolean }>();
    for (const u of accessUsers || []) byId.set(u.id, { userId: u.id, user: u, assigned: assigned.has(u.id) });
    for (const a of selectedProject?.assignments || []) if (a.user && canSeeWork(user, a.user) && !byId.has(a.userId)) byId.set(a.userId, { userId: a.userId, user: a.user, assigned: true });
    return Array.from(byId.values()).sort((a, b) => Number(b.assigned) - Number(a.assigned) || (a.user.name || '').localeCompare(b.user.name || ''));
  }, [accessUsers, selectedProject, user]);
  const todayIds = selectedProject?.todayEnteredUserIds || [];
  const hoursByUser = useMemo(() => {
    const out: Record<string, number> = {};
    for (const e of entries) out[e.userId] = (out[e.userId] || 0) + Number(e.hours || 0);
    return out;
  }, [entries]);
  const shownProjectMembers = projectMembers.filter((a) =>
    matchesSearch({ name: a.user.name, email: a.user.email, code: a.user.employeeCode, role: roleLabel(a.user.role) }, memberSearch),
  );
  const shownProjects = projects.filter((p) => matchesSearch({ name: p.name, description: p.description, status: p.status }, projectSearch));


  // ─── Small pieces ─────────────────────────────────────────────────────────────

  const statusPill = (s: string) => (
    <span className={`px-2 py-0.5 text-[10px] font-bold rounded whitespace-nowrap ${ENTRY_STATUS[s]?.cls || 'bg-slate-100 text-slate-600'}`}>
      {ENTRY_STATUS[s]?.label || s}
    </span>
  );

  const cellInput = 'input text-xs w-full !py-1.5';

  const draftCells = (d: Draft, set: (d: Draft) => void, focus = false) => (
    <>
      <td className="px-3 py-2 align-top">
        <textarea
          className={`${cellInput} resize-y min-h-[34px]`}
          rows={1}
          placeholder="What did you work on?"
          value={d.workDone}
          maxLength={2000}
          autoFocus={focus}
          onChange={(e) => set({ ...d, workDone: e.target.value })}
        />
      </td>
      <td className="px-3 py-2 align-top w-24">
        <input
          className={cellInput}
          type="number"
          min={0.25}
          max={24}
          step={0.25}
          placeholder="Hrs"
          value={d.hours}
          onChange={(e) => set({ ...d, hours: e.target.value })}
        />
      </td>
      <td className="px-3 py-2 align-top w-32">
        <select className={cellInput} value={d.status} onChange={(e) => set({ ...d, status: e.target.value })}>
          <option value="done">Done</option>
          <option value="in_progress">In progress</option>
          <option value="blocked">Blocked</option>
        </select>
      </td>
      <td className="px-3 py-2 align-top">
        <input
          className={cellInput}
          placeholder="Optional"
          value={d.remarks}
          maxLength={1000}
          onChange={(e) => set({ ...d, remarks: e.target.value })}
        />
      </td>
    </>
  );

  // ─── Render ───────────────────────────────────────────────────────────────────

  if (view === 'person' && selectedPerson) {
    return (
      <div className="bg-slate-50 dark:bg-[#0F1117] min-h-full">
        <PersonFolder
          person={selectedPerson}
          isMine={selectedPerson.id === user?.id}
          canWrite={canWrite}
          canRemoveOwn={canRemoveOwn}
          today={today}
          projectChoices={projects.filter((p) => !isClosed(p) && isMemberOf(p)).map((p) => ({ id: p.id, name: p.name }))}
          onBack={closePerson}
          onChanged={fetchProjects}
        />
      </div>
    );
  }

  return (
    <div className="space-y-6 bg-slate-50 dark:bg-[#0F1117] min-h-full">
      {/* Header */}
      <div className="flex items-start sm:items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-3 min-w-0">
          {view === 'project' && (
            <button
              type="button"
              onClick={backToProjects}
              aria-label="Back to projects"
              className="w-8 h-8 rounded-lg hover:bg-slate-200 dark:hover:bg-white/10 text-slate-600 dark:text-slate-400 flex items-center justify-center transition-colors shrink-0"
            >
              <ArrowLeft size={18} />
            </button>
          )}
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <Activity size={20} className="text-crm-blue" />
              <h1 className="text-xl font-black text-slate-950 dark:text-white">Daily Activities</h1>
              {view === 'project' && selectedProject && (
                <>
                  <ChevronRight size={16} className="text-slate-400" />
                  <span className="text-lg font-bold text-crm-blue truncate">{selectedProject.name}</span>
                  {canEditProjects && (
                    <button type="button" onClick={() => openEditProject(selectedProject)} className="p-1.5 rounded-lg text-slate-400 hover:text-crm-blue hover:bg-crm-blue/10" title="Rename / edit project" aria-label="Rename project">
                      <Pencil size={14} />
                    </button>
                  )}
                </>
              )}
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              {view === 'project'
                ? 'Press a date to see its work. Enter your own work for today in the form.'
                : tab === 'people'
                ? isManager
                  ? seesEveryone
                    ? 'Every person has a folder. Open one to see their work by date.'
                    : 'Your folder and the folders of the people below you. Open one to see the work by date.'
                  : 'Open your folder to enter your work for today.'
                : 'Project folders: work entered for each project.'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {view === 'project' && selectedProject && (
            <button
              type="button"
              onClick={() => exportRows(entries, `${selectedProject.name.replace(/[^\w-]+/g, '_')}_${month}.xlsx`)}
              className="btn bg-white dark:bg-[#181B26] border border-slate-200 dark:border-[#2A3042] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/5 font-bold text-xs gap-1.5 px-4 flex items-center rounded-xl"
            >
              <Download size={14} /> Download Excel
            </button>
          )}
          {view === 'projects' && tab === 'people' && people.length > 4 && (
            <TableSearch value={peopleSearch} onChange={setPeopleSearch} placeholder="Search name, ID, role…" />
          )}
          {view === 'projects' && tab === 'projects' && projects.length > 0 && (
            <TableSearch value={projectSearch} onChange={setProjectSearch} placeholder="Search projects…" />
          )}
          {view === 'projects' && tab === 'projects' && canEditProjects && (
            <button type="button" onClick={openCreateProject} className="btn-primary text-xs gap-1.5 px-4 font-bold flex items-center shadow-glow-blue">
              <Plus size={14} /> New Project
            </button>
          )}
        </div>
      </div>

      {/* ═══════════════════════ PROJECTS VIEW ═══════════════════════ */}
      {view === 'projects' && (
        <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-200/60 dark:bg-white/5 w-fit" role="tablist">
          {([['people', isManager ? `People (${people.length})` : 'My folder'], ['projects', `Projects (${projects.length})`]] as const).map(([key, text]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={tab === key}
              onClick={() => setTab(key)}
              className={`px-4 py-1.5 rounded-lg text-xs font-bold transition-colors ${tab === key ? 'bg-white dark:bg-[#181B26] text-crm-blue shadow-sm' : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'}`}
            >
              {text}
            </button>
          ))}
        </div>
      )}

      {view === 'projects' && tab === 'people' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
          {isManager && accessUsers === null ? (
            <p className="col-span-full text-center text-sm text-slate-400 py-10">Loading people…</p>
          ) : shownPeople.length === 0 ? (
            <p className="col-span-full text-center text-sm text-slate-400 py-10">
              {peopleSearch ? `No person matches “${peopleSearch}”.` : 'No user has Daily Activities access yet.'}
            </p>
          ) : (
            shownPeople.map((p) => {
              const hrs = todayByUser[p.id] || 0;
              const mine = p.id === user?.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => openPerson(p)}
                  className="text-left bg-white dark:bg-[#181B26] border border-slate-200 dark:border-[#2A3042] rounded-xl p-4 shadow-sm hover:border-crm-blue/50 hover:shadow-md transition-all flex items-center gap-3"
                >
                  <span className="w-11 h-11 shrink-0 rounded-xl bg-crm-blue/10 text-crm-blue flex items-center justify-center">
                    <FolderOpen size={20} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-bold text-slate-900 dark:text-white truncate">
                      {p.name}
                      {mine && <span className="ml-1.5 text-[10px] font-bold text-crm-blue">(you)</span>}
                    </span>
                    <span className="block text-[11px] text-slate-400 truncate">{p.employeeCode || '—'} · {roleLabel(p.role)}</span>
                    <span className={`mt-1 inline-flex items-center gap-1 text-[10px] font-bold ${hrs > 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
                      {hrs > 0 ? <><Check size={11} /> Entered today · {fmtHours(hrs)} h</> : 'Not entered today'}
                    </span>
                  </span>
                  <ChevronRight size={16} className="text-slate-300 shrink-0" />
                </button>
              );
            })
          )}
        </div>
      )}

      {view === 'projects' && tab === 'projects' && (
        <>
          {/* Project cards */}
          {loading && !error ? (
            <div className="flex justify-center py-16">
              <div className="flex gap-1">{[0, 1, 2].map((i) => <div key={i} className="w-2 h-2 rounded-full bg-crm-blue animate-bounce" style={{ animationDelay: `${i * 0.15}s` }} />)}</div>
            </div>
          ) : error && projects.length === 0 ? (
            <div className="py-8">
              <ErrorStateCard message={error.message} status={error.status} isNetworkError={error.isNetworkError} onRetry={fetchProjects} />
            </div>
          ) : projects.length === 0 ? (
            <div className="text-center py-16 text-slate-400">
              <FolderOpen size={40} className="mx-auto mb-3 opacity-40" />
              <p className="font-bold">No projects yet</p>
              <p className="text-xs mt-1">
                {canEditProjects ? 'Click New Project to add a project.' : 'Ask your Project Manager or Admin to add you to a project.'}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {shownProjects.length === 0 && (
                <p className="col-span-full text-center text-sm text-slate-400 py-8">No project matches “{projectSearch}”.</p>
              )}
              {shownProjects.map((p) => {
                const memberCount = p.assignments?.length || 0;
                const seen = (p.assignments || []).filter((a) => a.user && canSeeWork(user, a.user)).length;
                const entered = (p.assignments || []).filter((a) => (p.todayEnteredUserIds || []).includes(a.userId)).length;
                return (
                  <motion.div
                    key={p.id}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="bg-white dark:bg-[#181B26] border border-slate-200 dark:border-[#2A3042] rounded-xl shadow-sm hover:shadow-md transition-shadow group flex flex-col"
                  >
                    <button type="button" className="p-5 text-left flex-1" onClick={() => openProject(p)}>
                      <div className="flex items-start justify-between mb-3">
                        <div className="p-2.5 rounded-xl bg-crm-blue/10"><FolderOpen size={20} className="text-crm-blue" /></div>
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full capitalize ${PROJECT_STATUS_COLORS[p.status] || ''}`}>
                          {p.status.replace('_', ' ')}
                        </span>
                      </div>
                      <h3 className="font-bold text-slate-950 dark:text-white text-sm leading-snug mb-1 group-hover:text-crm-blue transition-colors">{p.name}</h3>
                      {p.description && <p className="text-xs text-slate-500 line-clamp-2 mb-3">{p.description}</p>}

                      <div className="my-3 pt-2 border-t border-slate-100 dark:border-[#2A3042]/60">
                        <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5 flex items-center gap-1">
                          <Users size={11} /> Team members ({memberCount})
                        </p>
                        {memberCount > 0 ? (
                          <div className="flex flex-wrap gap-1">
                            {p.assignments!.map((a) => {
                              const done = (p.todayEnteredUserIds || []).includes(a.userId);
                              return (
                                <span
                                  key={a.id}
                                  title={a.user && canSeeWork(user, a.user) ? (done ? 'Entered today' : 'Not entered today') : undefined}
                                  className={`inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-md font-medium ${
                                    done
                                      ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-900/20 dark:text-emerald-300'
                                      : 'bg-slate-100 dark:bg-[#202534] text-slate-700 dark:text-slate-300'
                                  }`}
                                >
                                  {done ? <Check size={10} /> : <User size={10} className="text-crm-blue" />}
                                  {a.user?.name}
                                </span>
                              );
                            })}
                          </div>
                        ) : (
                          <p className="text-[10px] text-slate-400 italic">No team members assigned</p>
                        )}
                      </div>

                      <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-[#2A3042] text-[10px] text-slate-400">
                        {isManager ? (
                          <span className={`font-bold ${seen > 0 && entered >= seen ? 'text-emerald-600 dark:text-emerald-400' : ''}`}>
                            Today: {entered} of {seen} entered
                          </span>
                        ) : (p.todayEnteredUserIds || []).includes(user?.id || '') ? (
                          <span className="font-bold text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-1"><Check size={11} /> You entered today</span>
                        ) : (
                          <span className="font-bold text-amber-600 dark:text-amber-400">Today: not entered yet</span>
                        )}
                        <span className="flex items-center gap-1 text-crm-blue font-bold">Open <ChevronRight size={11} /></span>
                      </div>
                    </button>

                    {(canAssign || canEditProjects || canDeleteProjects) && (
                      <div className="px-5 pb-4 flex gap-2">
                        {canAssign && (
                          <button type="button" onClick={() => openAssignModal(p)} className="flex-1 text-[11px] font-bold py-1.5 rounded-lg border border-crm-blue/30 text-crm-blue hover:bg-crm-blue/10 transition-colors flex items-center justify-center gap-1">
                            <UserPlus size={12} /> Assign Members
                          </button>
                        )}
                        {canEditProjects && (
                          <button type="button" onClick={() => openEditProject(p)} className="px-3 text-[11px] font-bold py-1.5 rounded-lg border border-slate-200 dark:border-[#2A3042] text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-white/5 transition-colors">
                            Edit
                          </button>
                        )}
                        {canDeleteProjects && (
                          <button type="button" onClick={() => deleteProject(p)} className="p-1.5 rounded-lg text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 border border-slate-200 dark:border-[#2A3042] transition-colors" title="Delete project">
                            <Trash2 size={13} />
                          </button>
                        )}
                      </div>
                    )}
                  </motion.div>
                );
              })}
            </div>
          )}

        </>
      )}

      {/* ═══════════════════════ PROJECT SHEET VIEW ═══════════════════════ */}
      {view === 'project' && selectedProject && (
        <>
          <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-2">
            {/* ── Calendar: press a date to see that day's work in a popup ── */}
            <section className="bg-white dark:bg-[#181B26] border border-slate-200 dark:border-[#2A3042] rounded-xl shadow-sm p-4">
              <div className="flex items-center justify-between mb-3">
                <button
                  type="button"
                  onClick={() => goToMonth(shiftMonth(month, -1))}
                  aria-label="Previous month"
                  className="w-8 h-8 rounded-lg hover:bg-slate-100 dark:hover:bg-white/10 text-slate-500 flex items-center justify-center"
                >
                  <ChevronLeft size={16} />
                </button>
                <span className="text-sm font-black text-slate-900 dark:text-white">{showMonth(month)}</span>
                <button
                  type="button"
                  onClick={() => goToMonth(shiftMonth(month, 1))}
                  disabled={month >= monthOf(today)}
                  aria-label="Next month"
                  className="w-8 h-8 rounded-lg hover:bg-slate-100 dark:hover:bg-white/10 text-slate-500 flex items-center justify-center disabled:opacity-30 disabled:hover:bg-transparent"
                >
                  <ChevronRight size={16} />
                </button>
              </div>

              <div className="grid grid-cols-7 gap-1.5 text-center">
                {WEEKDAYS.map((w) => (
                  <div key={w} className="text-[10px] font-bold text-slate-400 uppercase py-1">{w}</div>
                ))}
                {Array.from({ length: leadingBlanks(month) }).map((_, i) => <div key={`b${i}`} />)}
                {Array.from({ length: daysInMonth(month) }).map((_, i) => {
                  const day = `${month}-${String(i + 1).padStart(2, '0')}`;
                  const rows = byDay.get(day) || [];
                  const hours = rows.reduce((s, e) => s + (Number(e.hours) || 0), 0);
                  const isFuture = day > today;
                  const isToday = day === today;
                  return (
                    <button
                      key={day}
                      type="button"
                      disabled={isFuture}
                      onClick={() => pickDay(day)}
                      title={isFuture ? undefined : rows.length ? `${rows.length} row${rows.length === 1 ? '' : 's'} · ${fmtHours(hours)} h — click to see` : 'Nothing entered — click to see'}
                      className={`h-14 rounded-lg flex flex-col items-center justify-center text-sm font-bold transition-colors ${
                        isToday
                          ? 'bg-crm-blue text-white shadow hover:bg-crm-blue-hover'
                          : isFuture
                          ? 'text-slate-300 dark:text-slate-700 cursor-not-allowed'
                          : rows.length
                          ? 'bg-emerald-50 dark:bg-emerald-900/20 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/40'
                          : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10'
                      }`}
                    >
                      <span>{i + 1}</span>
                      {rows.length > 0 && (
                        <span className={`text-[10px] font-mono leading-none mt-1 ${isToday ? 'text-white/90' : ''}`}>{fmtHours(hours)}h</span>
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="mt-3 pt-3 border-t border-slate-100 dark:border-[#2A3042] flex items-center justify-between gap-2 flex-wrap text-[10px] text-slate-400">
                <span className="inline-flex items-center gap-3">
                  <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded bg-crm-blue" /> Today</span>
                  <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded bg-emerald-100 dark:bg-emerald-900/40" /> Work entered</span>
                  <span>Press a date to see its work</span>
                </span>
                <span className="font-mono font-bold">{fmtHours(monthHours)} h this month</span>
              </div>

            </section>

            {/* ── Team in this project (admins / managers): who entered today, hours, show one person's work ── */}
            {isManager && (
              <section className="xl:row-span-2 bg-white dark:bg-[#181B26] border border-slate-200 dark:border-[#2A3042] rounded-xl shadow-sm p-4 space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div>
                    <h3 className="text-sm font-black text-slate-950 dark:text-white flex items-center gap-2">
                      <Users size={15} className="text-crm-blue" /> Team ({projectMembers.length}){seesEveryone ? ' · everyone with Daily Activities access' : ' · you and the people below you'}
                    </h3>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      {projectMembers.filter((m) => m.assigned).length} in this project · today {projectMembers.filter((m) => todayIds.includes(m.userId)).length} entered · press a name to see only their work
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {projectMembers.length > 4 && <TableSearch value={memberSearch} onChange={setMemberSearch} placeholder="Search name or ID…" />}
                    {canAssign && (
                      <button type="button" onClick={() => openAssignModal(selectedProject)} className="text-[11px] font-bold px-3 py-1.5 rounded-lg border border-crm-blue/30 text-crm-blue hover:bg-crm-blue/10 flex items-center gap-1 whitespace-nowrap">
                        <UserPlus size={12} /> Assign
                      </button>
                    )}
                  </div>
                </div>
                {projectMembers.length === 0 ? (
                  <p className="text-xs text-slate-400 py-4 text-center">{accessUsers === null ? 'Loading people…' : 'No user has Daily Activities access yet.'}</p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-[#2A3042] border border-slate-100 dark:border-[#2A3042] rounded-lg">
                    <button
                      type="button"
                      onClick={() => changeMember('')}
                      className={`w-full flex items-center justify-between px-3 py-2 text-left text-xs ${memberFilter === '' ? 'bg-crm-blue/10' : 'hover:bg-slate-50 dark:hover:bg-white/[0.03]'}`}
                    >
                      <span className="font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2"><Users size={13} className="text-slate-400" /> Everyone</span>
                      {memberFilter === '' && <span className="text-[10px] font-bold text-crm-blue">Showing</span>}
                    </button>
                    {shownProjectMembers.length === 0 && (
                      <p className="px-3 py-3 text-xs text-slate-400 text-center">No member matches “{memberSearch}”.</p>
                    )}
                    {shownProjectMembers.map((m) => {
                      const u = m.user;
                      const on = memberFilter === m.userId;
                      const entered = todayIds.includes(m.userId);
                      const hours = memberFilter === '' || on ? fmtHours(hoursByUser[m.userId] || 0) + ' h' : '—';
                      return (
                        <div key={m.userId} className={`flex items-center gap-3 px-3 py-2 text-xs ${on ? 'bg-crm-blue/10' : 'hover:bg-slate-50 dark:hover:bg-white/[0.03]'}`}>
                          <button type="button" onClick={() => changeMember(on ? '' : m.userId)} className="flex-1 min-w-0 flex items-center gap-2.5 text-left" title={on ? 'Show everyone' : `Show only ${u.name}'s work`}>
                            <span className="w-7 h-7 shrink-0 rounded-lg bg-crm-blue/10 text-crm-blue flex items-center justify-center font-bold">{u.name?.charAt(0)?.toUpperCase() || 'U'}</span>
                            <span className="min-w-0">
                              <span className="block font-bold text-slate-900 dark:text-white truncate">{u.name}</span>
                              <span className="block text-[10px] text-slate-400 truncate">{u.employeeCode || '—'} · {roleLabel(u.role)}</span>
                            </span>
                          </button>
                          {!m.assigned ? (
                            canAssign ? (
                              <button type="button" disabled={addingMemberId === m.userId} onClick={() => addToProject(u)} className="text-[10px] font-bold px-2 py-1 rounded-md border border-crm-blue/30 text-crm-blue hover:bg-crm-blue/10 whitespace-nowrap disabled:opacity-50" title="Add to this project so they can enter work here">
                                {addingMemberId === m.userId ? 'Adding…' : '+ Add to project'}
                              </button>
                            ) : (
                              <span className="text-[10px] font-bold text-slate-400 whitespace-nowrap">Not in project</span>
                            )
                          ) : entered ? (
                            <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-600 dark:text-emerald-400 whitespace-nowrap"><Check size={12} /> Entered today</span>
                          ) : (
                            <span className="text-[10px] font-bold text-amber-600 dark:text-amber-400 whitespace-nowrap">Not yet today</span>
                          )}
                          <span className="w-16 text-right font-mono font-bold text-slate-600 dark:text-slate-300" title="Hours this month">{hours}</span>
                          <button type="button" onClick={() => openMemberWork(u)} className="p-1.5 rounded-lg text-slate-400 hover:text-crm-blue hover:bg-crm-blue/10" title="Last 30 days, all projects">
                            <Eye size={13} />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            )}

            {/* ── Entry place (bottom): your own work, today only ── */}
            {canEnterIn(selectedProject) ? (
              <section className="bg-white dark:bg-[#181B26] border-2 border-crm-blue/30 rounded-xl shadow-sm p-4 space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <h3 className="text-sm font-black text-slate-950 dark:text-white flex items-center gap-2">
                    <Plus size={15} className="text-crm-blue" /> Enter your work for today · {showDay(today)}
                  </h3>
                  {justSaved && (
                    <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-1"><Check size={12} /> Saved</span>
                  )}
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">Work done *</label>
                  <textarea
                    className="input text-sm w-full resize-y min-h-[70px]"
                    rows={3}
                    maxLength={2000}
                    placeholder="What did you work on?"
                    value={addDraft.workDone}
                    onChange={(e) => setAddDraft({ ...addDraft, workDone: e.target.value })}
                  />
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-[120px_160px_1fr] gap-3">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">Hours *</label>
                    <input
                      className="input text-sm w-full"
                      type="number"
                      min={0.25}
                      max={24}
                      step={0.25}
                      placeholder="e.g. 2"
                      value={addDraft.hours}
                      onChange={(e) => setAddDraft({ ...addDraft, hours: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">Status</label>
                    <select className="input text-sm w-full" value={addDraft.status} onChange={(e) => setAddDraft({ ...addDraft, status: e.target.value })}>
                      <option value="done">Done</option>
                      <option value="in_progress">In progress</option>
                      <option value="blocked">Blocked</option>
                    </select>
                  </div>
                  <div className="col-span-2 sm:col-span-1">
                    <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">Remarks</label>
                    <input
                      className="input text-sm w-full"
                      placeholder="Optional"
                      maxLength={1000}
                      value={addDraft.remarks}
                      onChange={(e) => setAddDraft({ ...addDraft, remarks: e.target.value })}
                    />
                  </div>
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={addSaving}
                    onClick={() =>
                      addEntry(
                        selectedProject.id,
                        addDraft,
                        () => {
                          setAddDraft(EMPTY_DRAFT);
                          setJustSaved(true);
                          window.setTimeout(() => setJustSaved(false), 2500);
                        },
                        setAddSaving,
                      )
                    }
                    className="btn-primary text-xs px-5 font-bold flex items-center gap-1.5"
                  >
                    <Plus size={13} /> {addSaving ? 'Saving…' : 'Save work'}
                  </button>
                </div>
              </section>
            ) : (
              <div className="bg-slate-100/70 dark:bg-white/[0.03] border border-dashed border-slate-300 dark:border-[#2A3042] rounded-xl px-4 py-3 text-xs text-slate-500 inline-flex items-center gap-1.5 w-full">
                <Lock size={12} />
                {isClosed(selectedProject)
                  ? 'This project is completed, so no new work can be entered.'
                  : !canWrite
                  ? 'You have view-only access to Daily Activities.'
                  : 'You are not assigned to this project, so you cannot enter work here.'}
              </div>
            )}
          </div>

          {/* ── Popup: the pressed date's work ── */}
          <AnimatePresence>
            {dayOpen && (
              <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm" onClick={closeDay}>
                <motion.div
                  initial={{ opacity: 0, scale: 0.95 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.95 }}
                  onClick={(ev) => ev.stopPropagation()}
                  role="dialog"
                  aria-label={`Work on ${showDay(selectedDay)}`}
                  className="w-full max-w-4xl max-h-[85vh] flex flex-col bg-white dark:bg-[#181B26] border border-slate-200 dark:border-[#2A3042] rounded-2xl shadow-2xl"
                >
                  <div className="flex items-center justify-between gap-2 px-5 py-4 border-b border-slate-200 dark:border-[#2A3042]">
                    <div>
                      <h3 className="font-black text-slate-950 dark:text-white flex items-center gap-2">
                        {selectedIsToday ? <Calendar size={16} className="text-crm-blue" /> : <Lock size={14} className="text-slate-400" />}
                        {showLongDay(selectedDay)}
                        {selectedIsToday ? (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-crm-blue/10 text-crm-blue">Today</span>
                        ) : (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-white/10 text-slate-500">Locked</span>
                        )}
                      </h3>
                      <p className="text-[11px] text-slate-400 mt-0.5">
                        {selectedProject.name} · {dayRows.length} row{dayRows.length === 1 ? '' : 's'} · {fmtHours(dayHours)} h
                        {!isManager && ' · your work'}
                      </p>
                    </div>
                    <button type="button" onClick={closeDay} aria-label="Close" className="w-8 h-8 rounded-lg hover:bg-slate-100 dark:hover:bg-white/10 text-slate-400 flex items-center justify-center"><X size={16} /></button>
                  </div>

                  <div className="overflow-auto">
                    <table className="w-full text-xs min-w-[620px]">
                      <thead className="bg-slate-50 dark:bg-[#141722] sticky top-0">
                        <tr>
                          {[...(isManager ? ['Member'] : []), 'Work done', 'Hours', 'Status', 'Remarks', ''].map((h) => (
                            <th key={h} className="px-3 py-2 text-left text-[10px] font-bold text-slate-500 uppercase tracking-wider">{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-[#2A3042]">
                        {entriesLoading ? (
                          <tr><td colSpan={6} className="py-10 text-center text-slate-400">Loading…</td></tr>
                        ) : dayRows.length === 0 ? (
                          <tr>
                            <td colSpan={6} className="py-10 text-center text-slate-400">
                              {selectedIsToday ? 'Nothing entered yet today.' : 'No work was entered on this day.'}
                            </td>
                          </tr>
                        ) : (
                          dayRows.map((e) => {
                            const mine = isMineToday(e);
                            if (editingId === e.id) {
                              return (
                                <tr key={e.id} className="bg-crm-blue/5">
                                  {isManager && <td className="px-3 py-2 align-top font-bold">{e.user?.name}</td>}
                                  {draftCells(editDraft, setEditDraft, true)}
                                  <td className="px-3 py-2 align-top whitespace-nowrap">
                                    <button type="button" onClick={saveEdit} disabled={editSaving} className="p-1.5 rounded-lg text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-900/20" title="Save"><Check size={14} /></button>
                                    <button type="button" onClick={() => setEditingId(null)} className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-white/10" title="Cancel"><X size={14} /></button>
                                  </td>
                                </tr>
                              );
                            }
                            return (
                              <tr key={e.id}>
                                {isManager && (
                                  <td className="px-3 py-2.5 font-bold text-slate-700 dark:text-slate-200 whitespace-nowrap align-top">
                                    {e.user?.name}
                                    {e.userId === user?.id && <span className="ml-1 text-[10px] font-bold text-crm-blue">(you)</span>}
                                  </td>
                                )}
                                <td className="px-3 py-2.5 text-slate-700 dark:text-slate-200 whitespace-pre-wrap align-top">{e.workDone}</td>
                                <td className="px-3 py-2.5 font-mono font-bold text-crm-blue align-top">{fmtHours(e.hours)}</td>
                                <td className="px-3 py-2.5 align-top">{statusPill(e.status)}</td>
                                <td className="px-3 py-2.5 text-slate-500 align-top">{e.remarks || '—'}</td>
                                <td className="px-3 py-2.5 whitespace-nowrap align-top">
                                  {mine && canWrite ? (
                                    <>
                                      <button type="button" onClick={() => startEdit(e)} className="p-1.5 rounded-lg text-crm-blue hover:bg-crm-blue/10" title="Edit"><Pencil size={13} /></button>
                                      {canRemoveOwn && (
                                        <button type="button" onClick={() => removeEntry(e)} className="p-1.5 rounded-lg text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20" title="Delete"><Trash2 size={13} /></button>
                                      )}
                                    </>
                                  ) : (
                                    <span title={e.workDate === today ? 'Only the person who entered it can change this row' : 'Earlier days are locked'} className="inline-flex p-1.5 text-slate-300 dark:text-slate-600">
                                      <Lock size={13} />
                                    </span>
                                  )}
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>

                  {!selectedIsToday && (
                    <p className="px-5 py-3 border-t border-slate-100 dark:border-[#2A3042] text-[11px] text-slate-400 inline-flex items-center gap-1.5">
                      <Lock size={11} /> Earlier days are locked and cannot be changed.
                    </p>
                  )}
                </motion.div>
              </div>
            )}
          </AnimatePresence>

          {/* Earlier Excel uploads (read-only) */}
          {(selectedProject._count?.dailyLogs ?? 0) > 0 && (
            <section className="bg-white dark:bg-[#181B26] border border-slate-200 dark:border-[#2A3042] rounded-xl">
              <button
                type="button"
                onClick={() => {
                  const next = !uploadsOpen;
                  setUploadsOpen(next);
                  if (next && uploads.length === 0) fetchUploads(selectedProject.id);
                }}
                className="w-full px-4 py-3 flex items-center justify-between text-left"
              >
                <span className="text-sm font-black text-slate-800 dark:text-slate-100 flex items-center gap-2">
                  <FileSpreadsheet size={15} className="text-emerald-500" /> Earlier uploads ({selectedProject._count?.dailyLogs}) · read-only
                </span>
                <ChevronDown size={16} className={`text-slate-400 transition-transform ${uploadsOpen ? 'rotate-180' : ''}`} />
              </button>
              {uploadsOpen && (
                <div className="overflow-x-auto border-t border-slate-100 dark:border-[#2A3042]">
                  {uploadsLoading ? (
                    <p className="p-4 text-xs text-slate-400">Loading…</p>
                  ) : uploads.length === 0 ? (
                    <p className="p-4 text-xs text-slate-400">No earlier uploads you can see.</p>
                  ) : (
                    <table className="w-full text-xs min-w-[680px]">
                      <thead className="bg-slate-50 dark:bg-[#141722]">
                        <tr>
                          {['Date', 'File', 'Summary', 'Rows', 'Uploaded by', ''].map((h) => (
                            <th key={h} className="px-3 py-2 text-left text-[10px] font-bold text-slate-500 uppercase tracking-wider">{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-[#2A3042]">
                        {uploads.map((u) => {
                          let count = 0;
                          try { count = JSON.parse(u.recordsJson || '[]').length; } catch { /* ignore */ }
                          return (
                            <tr key={u.id}>
                              <td className="px-3 py-2 font-mono text-slate-500 whitespace-nowrap">{format(new Date(u.logDate), 'dd MMM yyyy')}</td>
                              <td className="px-3 py-2 text-slate-600 dark:text-slate-300">{u.fileName || '—'}</td>
                              <td className="px-3 py-2 text-slate-600 dark:text-slate-300">{u.taskSummary || '—'}</td>
                              <td className="px-3 py-2 font-mono">{count}</td>
                              <td className="px-3 py-2 text-slate-600 dark:text-slate-300">{u.uploadedBy?.name || '—'}</td>
                              <td className="px-3 py-2 whitespace-nowrap">
                                {count > 0 && (
                                  <button type="button" onClick={() => setViewingUpload(u)} className="p-1.5 rounded-lg text-crm-blue hover:bg-crm-blue/10" title="View"><Eye size={13} /></button>
                                )}
                                {canDeleteProjects && (
                                  <button type="button" onClick={() => deleteUpload(u)} className="p-1.5 rounded-lg text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20" title="Delete upload"><Trash2 size={13} /></button>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  )}
                </div>
              )}
            </section>
          )}
        </>
      )}

      {/* ─── Create / Edit Project Modal ─────────────────────────────────────── */}
      <AnimatePresence>
        {projectModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
            <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.95 }} className="w-full max-w-md bg-white dark:bg-[#181B26] border border-slate-200 dark:border-[#2A3042] rounded-2xl shadow-2xl p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-bold text-slate-950 dark:text-white">{editingProject ? 'Edit Project' : 'New Project'}</h3>
                <button aria-label="Close" type="button" onClick={() => setProjectModal(false)} className="w-7 h-7 rounded-lg hover:bg-slate-100 dark:hover:bg-white/10 text-slate-400 flex items-center justify-center"><X size={16} /></button>
              </div>
              <div className="space-y-3">
                <div>
                  <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5">Project Name *</label>
                  <input className="input text-sm w-full" placeholder="Enter project name" maxLength={100} value={projectForm.name} onChange={(e) => setProjectForm((f) => ({ ...f, name: e.target.value }))} />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5">Description</label>
                  <textarea className="input text-sm w-full resize-none" rows={3} maxLength={1000} placeholder="Brief project overview..." value={projectForm.description} onChange={(e) => setProjectForm((f) => ({ ...f, description: e.target.value }))} />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5">Status</label>
                  <select className="input text-sm w-full" value={projectForm.status} onChange={(e) => setProjectForm((f) => ({ ...f, status: e.target.value }))}>
                    <option value="planned">Planned</option>
                    <option value="active">Active</option>
                    <option value="on_hold">On hold</option>
                    <option value="completed">Completed (no new rows)</option>
                    <option value="cancelled">Cancelled (no new rows)</option>
                  </select>
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-[#2A3042]">
                <button type="button" onClick={() => setProjectModal(false)} className="btn-ghost text-xs px-4">Cancel</button>
                <button type="button" onClick={saveProject} disabled={savingProject || !projectForm.name.trim()} className="btn-primary text-xs px-5 font-bold">
                  {savingProject ? 'Saving...' : editingProject ? 'Save Changes' : 'Create Project'}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ─── Assign Members Modal ────────────────────────────────────────────── */}
      <AnimatePresence>
        {assignModal && assigningProject && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
            <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.95 }} className="w-full max-w-lg bg-white dark:bg-[#181B26] border border-slate-200 dark:border-[#2A3042] rounded-2xl shadow-2xl p-6 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="font-bold text-slate-950 dark:text-white flex items-center gap-2"><UserPlus size={18} className="text-crm-blue" /> Assign members</h3>
                  <p className="text-xs text-slate-400 mt-0.5">{assigningProject.name} · people who can open Daily Activities</p>
                </div>
                <button aria-label="Close" type="button" onClick={() => setAssignModal(false)} className="w-7 h-7 rounded-lg hover:bg-slate-100 dark:hover:bg-white/10 text-slate-400 flex items-center justify-center"><X size={16} /></button>
              </div>
              <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                {assignableUsers.length === 0 ? (
                  <p className="text-xs text-slate-400 italic py-4 text-center">Loading team members…</p>
                ) : (
                  assignableUsers.map((u) => {
                    const checked = selectedMemberIds.includes(u.id);
                    return (
                      <label key={u.id} className={`flex items-center justify-between p-3 rounded-xl border cursor-pointer transition-colors ${checked ? 'bg-crm-blue/10 border-crm-blue/40 text-slate-900 dark:text-white' : 'bg-slate-50 dark:bg-[#141722] border-slate-200 dark:border-[#2A3042] text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/5'}`}>
                        <span className="flex items-center gap-2.5">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => setSelectedMemberIds((ids) => (checked ? ids.filter((x) => x !== u.id) : [...ids, u.id]))}
                            className="rounded border-slate-300 text-crm-blue focus:ring-crm-blue"
                          />
                          <span>
                            <span className="block text-xs font-bold">{u.name}</span>
                            <span className="block text-[10px] text-slate-400 font-mono">{u.employeeCode}{u.email ? ` • ${u.email}` : ''}</span>
                          </span>
                        </span>
                        <span className="px-2 py-0.5 text-[10px] font-bold rounded bg-slate-200 dark:bg-white/10 text-slate-600 dark:text-slate-300">{roleLabel(u.role)}</span>
                      </label>
                    );
                  })
                )}
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-[#2A3042]">
                <button type="button" onClick={() => setAssignModal(false)} className="btn-ghost text-xs px-4">Cancel</button>
                <button type="button" onClick={saveAssignments} disabled={savingAssignments} className="btn-primary text-xs px-5 font-bold">{savingAssignments ? 'Saving...' : 'Save members'}</button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ─── Member Work Modal (managers) ────────────────────────────────────── */}
      <AnimatePresence>
        {memberModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
            <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.95 }} className="w-full max-w-4xl max-h-[85vh] flex flex-col bg-white dark:bg-[#181B26] border border-slate-200 dark:border-[#2A3042] rounded-2xl shadow-2xl">
              <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-[#2A3042]">
                <div>
                  <h3 className="font-bold text-slate-950 dark:text-white">{memberModal.member.name} · last 30 days</h3>
                  <p className="text-xs text-slate-400">{memberModal.member.employeeCode} · {roleLabel(memberModal.member.role)} · {fmtHours(memberModal.rows.reduce((s, e) => s + (Number(e.hours) || 0), 0))} h</p>
                </div>
                <div className="flex items-center gap-2">
                  <button type="button" onClick={() => exportRows(memberModal.rows, `${memberModal.member.name.replace(/[^\w-]+/g, '_')}_last_30_days.xlsx`)} className="p-2 rounded-lg text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-900/20" title="Download Excel"><Download size={15} /></button>
                  <button aria-label="Close" type="button" onClick={() => setMemberModal(null)} className="w-7 h-7 rounded-lg hover:bg-slate-100 dark:hover:bg-white/10 text-slate-400 flex items-center justify-center"><X size={16} /></button>
                </div>
              </div>
              <div className="overflow-auto">
                {memberModal.loading ? (
                  <p className="p-8 text-center text-xs text-slate-400">Loading…</p>
                ) : memberModal.rows.length === 0 ? (
                  <p className="p-8 text-center text-xs text-slate-400">No rows in the last 30 days.</p>
                ) : (
                  <table className="w-full text-xs min-w-[680px]">
                    <thead className="bg-slate-50 dark:bg-[#141722] sticky top-0">
                      <tr>
                        {['Date', 'Project', 'Work done', 'Hours', 'Status', 'Remarks'].map((h) => (
                          <th key={h} className="px-3 py-2 text-left text-[10px] font-bold text-slate-500 uppercase tracking-wider">{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-[#2A3042]">
                      {memberModal.rows.map((e) => (
                        <tr key={e.id}>
                          <td className="px-3 py-2 font-mono text-slate-500 whitespace-nowrap">{showDay(e.workDate)}</td>
                          <td className="px-3 py-2 font-bold text-slate-700 dark:text-slate-200">{e.project?.name}</td>
                          <td className="px-3 py-2 text-slate-700 dark:text-slate-200 whitespace-pre-wrap">{e.workDone}</td>
                          <td className="px-3 py-2 font-mono font-bold">{fmtHours(e.hours)}</td>
                          <td className="px-3 py-2">{statusPill(e.status)}</td>
                          <td className="px-3 py-2 text-slate-500">{e.remarks || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ─── Earlier Upload Viewer ───────────────────────────────────────────── */}
      <AnimatePresence>
        {viewingUpload && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
            <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.95 }} className="w-full max-w-4xl max-h-[85vh] flex flex-col bg-white dark:bg-[#181B26] border border-slate-200 dark:border-[#2A3042] rounded-2xl shadow-2xl">
              <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-[#2A3042]">
                <h3 className="font-bold text-slate-950 dark:text-white">{viewingUpload.fileName || 'Earlier upload'} · read-only</h3>
                <button aria-label="Close" type="button" onClick={() => setViewingUpload(null)} className="w-7 h-7 rounded-lg hover:bg-slate-100 dark:hover:bg-white/10 text-slate-400 flex items-center justify-center"><X size={16} /></button>
              </div>
              <div className="overflow-auto p-4">
                {(() => {
                  let rows: any[] = [];
                  try { rows = JSON.parse(viewingUpload.recordsJson || '[]'); } catch { /* ignore */ }
                  const cols = rows.length ? Object.keys(rows[0]) : [];
                  return (
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50 dark:bg-[#141722]">
                        <tr>{cols.map((c) => <th key={c} className="px-3 py-2 text-left text-[10px] font-bold text-slate-500 uppercase">{c}</th>)}</tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-[#2A3042]">
                        {rows.map((r, i) => (
                          <tr key={i}>{cols.map((c) => <td key={c} className="px-3 py-2 text-slate-700 dark:text-slate-300">{String(r[c] ?? '')}</td>)}</tr>
                        ))}
                      </tbody>
                    </table>
                  );
                })()}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
