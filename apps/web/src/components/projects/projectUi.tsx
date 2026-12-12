/** Small pieces shared by the Projects page, its forms and the project box on other forms. */
import React from 'react';

export interface Person {
  id: string;
  name: string;
  employeeCode?: string;
}
export interface ProjectRow {
  id: string;
  name: string;
  description: string | null;
  status: string;
  type: string | null;
  customerId: string | null;
  customer: { id: string; name: string } | null;
  createdById: string | null;
  managerId: string | null;
  manager: Person | null;
  startDate: string | null;
  dueDate: string | null;
  budget: number | null;
  archivedAt: string | null;
  createdAt: string;
  members: Person[];
  tasks: number;
  tasksDone: number;
  hours: number;
}
export interface Task {
  id: string;
  title: string;
  notes: string | null;
  status: string;
  assigneeId: string | null;
  assignee: Person | null;
  createdById: string | null;
  dueDate: string | null;
  doneAt: string | null;
}
export interface Paper {
  kind: 'lead' | 'quotation' | 'order' | 'invoice' | 'bill';
  docType?: string;
  id: string;
  number: string;
  name: string;
  status: string;
  amount: number | null;
  part?: boolean;
  date: string;
}
export interface ProjectDetail extends Omit<ProjectRow, 'tasks' | 'tasksDone' | 'hours'> {
  tasks: Task[];
  entries: { id: string; workDate: string; workDone: string; hours: number; status: string; remarks: string | null; chargeable: boolean; request: { id: string; title: string } | null; user: Person }[];
  hoursByPerson: { user?: Person; hours: number; chargeable: number }[];
  documents: Paper[];
  /** How many lines the components list has */
  parts: number;
  counts: { charges: number; renewals: number; requests: number; openRequests: number; contents: number; campaigns: number; files: number };
  can: { edit: boolean; remove: boolean; seeAll: boolean; team: boolean; billing: boolean; money: boolean };
}

export const PROJECT_STATUS: [string, string][] = [
  ['planned', 'Planned'],
  ['active', 'Active'],
  ['on_hold', 'On hold'],
  ['completed', 'Completed'],
  ['cancelled', 'Cancelled'],
];
export const TASK_STATUS: [string, string][] = [
  ['todo', 'To do'],
  ['in_progress', 'In progress'],
  ['blocked', 'Stuck'],
  ['done', 'Done'],
];
const LABEL: Record<string, string> = Object.fromEntries([...PROJECT_STATUS, ...TASK_STATUS]);
const GREY = 'bg-slate-200 text-slate-800 dark:bg-slate-500/20 dark:text-slate-200';
const STYLE: Record<string, string> = {
  active: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300',
  done: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300',
  completed: 'bg-blue-100 text-blue-800 dark:bg-blue-500/20 dark:text-blue-200',
  in_progress: 'bg-blue-100 text-blue-800 dark:bg-blue-500/20 dark:text-blue-200',
  on_hold: 'bg-amber-100 text-amber-900 dark:bg-amber-500/15 dark:text-amber-300',
  blocked: 'bg-red-100 text-red-800 dark:bg-red-500/20 dark:text-red-300',
};

export const StatusPill = ({ status, archived }: { status: string; archived?: boolean }) => (
  <span className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-bold ${archived ? GREY : STYLE[status] || GREY}`}>
    {archived ? 'Archived' : LABEL[status] || status.replace(/_/g, ' ')}
  </span>
);

/** Finished work is never late */
export const isLate = (due: string | null, status: string, today: string) => Boolean(due && due < today && !['done', 'completed', 'cancelled'].includes(status));

export const Progress = ({ done, total }: { done: number; total: number }) =>
  total ? (
    <span className="flex min-w-28 items-center gap-2 text-xs">
      <span role="progressbar" aria-label="Tasks done" aria-valuenow={done} aria-valuemin={0} aria-valuemax={total} className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-200 dark:bg-[#2A3042]">
        <span className="block h-full rounded-full bg-emerald-500" style={{ width: `${(done / total) * 100}%` }} />
      </span>
      <span className="whitespace-nowrap">{done} of {total}</span>
    </span>
  ) : (
    <span className="text-xs text-slate-600 dark:text-slate-400">No tasks</span>
  );
