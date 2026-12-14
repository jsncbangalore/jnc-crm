// Shared helpers for the Daily Activities page (project folders and person folders).
import { format } from 'date-fns';
import { ROLE_RANKS, normalizeRole } from '../../config/roles-permissions';

export type Person = { id: string; name: string; employeeCode: string; role: string; email?: string };

// Who may see whose daily work; the server decides with the same rule (apps/api/src/activities/work-visibility.ts)
export const SEE_EVERYONE = ['platform_super_admin', 'platform_admin', 'administrator'];
export const MANAGER_ROLES = [...SEE_EVERYONE, 'sub_administrator', 'project_manager', 'developer_lead'];
export const rankOf = (role?: string | null) => ROLE_RANKS[normalizeRole(role)] || 0;

/** Yourself always; administrators everyone; other managers only the roles below them */
export const canSeeWork = (viewer: { id: string; role?: string | null } | null | undefined, person: { id: string; role?: string | null }) => {
  if (!viewer) return false;
  if (viewer.id === person.id) return true;
  const role = normalizeRole(viewer.role);
  return SEE_EVERYONE.includes(role) || (MANAGER_ROLES.includes(role) && rankOf(person.role) < rankOf(role));
};

export type WorkEntry = {
  id: string;
  projectId: string | null; // null = general work, not tied to a project
  userId: string;
  workDate: string; // YYYY-MM-DD (India)
  workDone: string;
  hours: number;
  status: 'done' | 'in_progress' | 'blocked' | string;
  remarks?: string | null;
  user?: Person;
  project?: { id: string; name: string } | null;
};

export type Draft = { workDone: string; hours: string; status: string; remarks: string };
export const EMPTY_DRAFT: Draft = { workDone: '', hours: '', status: 'done', remarks: '' };

export const ENTRY_STATUS: Record<string, { label: string; cls: string }> = {
  done: { label: 'Done', cls: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300' },
  in_progress: { label: 'In progress', cls: 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300' },
  blocked: { label: 'Blocked', cls: 'bg-rose-100 text-rose-700 dark:bg-rose-900/30 dark:text-rose-300' },
};

const ROLE_LABEL: Record<string, string> = {
  platform_super_admin: 'Super Admin',
  platform_admin: 'Platform Admin',
  administrator: 'Administrator',
  sub_administrator: 'Sub-Administrator',
  project_manager: 'PM / Manager',
  developer_lead: 'Dev Lead',
  store_inventory_manager: 'Store / Inventory',
  finance_specialist: 'Finance',
  accountant: 'Accountant',
  sales_representative: 'Sales Rep',
  developer: 'Developer',
};
export const roleLabel = (r?: string) => ROLE_LABEL[normalizeRole(r)] || r || '—';

/** India calendar day YYYY-MM-DD (the server's "today" is the source of truth; this is only a fallback). */
export const indiaToday = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
export const shiftDay = (day: string, delta: number) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
};
export const showDay = (day: string) => format(new Date(`${day}T00:00:00`), 'dd MMM yyyy');
export const showLongDay = (day: string) => format(new Date(`${day}T00:00:00`), 'EEEE, dd MMM yyyy');

// Calendar month helpers (month = 'YYYY-MM')
export const monthOf = (day: string) => day.slice(0, 7);
export const daysInMonth = (month: string) => {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
};
export const shiftMonth = (month: string, delta: number) => {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + delta, 1)).toISOString().slice(0, 7);
};
export const showMonth = (month: string) => format(new Date(`${month}-01T00:00:00`), 'MMMM yyyy');
/** Blank cells before day 1 so weeks start on Monday */
export const leadingBlanks = (month: string) => {
  const [y, m] = month.split('-').map(Number);
  return (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
};
export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export const fmtHours = (h: number) => (Math.round(h * 100) / 100).toString();

export const apiMessage = (err: any, fallback: string) => {
  const m = err?.response?.data?.message;
  if (Array.isArray(m)) return m.join(' ');
  return m || err?.message || fallback;
};

export const draftProblem = (d: Draft): string | null => {
  if (!d.workDone.trim()) return 'Please enter the work done.';
  const h = Number(d.hours);
  if (!d.hours || !Number.isFinite(h) || h <= 0) return 'Please enter the hours spent.';
  if (h > 24) return 'Hours cannot be more than 24.';
  return null;
};

export const draftToPayload = (d: Draft) => ({
  workDone: d.workDone.trim(),
  hours: Number(d.hours),
  status: d.status,
  remarks: d.remarks.trim() || undefined,
});
