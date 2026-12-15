/** Lead flows: the words, the step kinds, ready-made flows and the small helpers that change the list of steps. */
import { Clock, Flag, GitBranch, ListTodo, LucideIcon, Mail, MessageCircle, Send, StopCircle, UserPlus } from 'lucide-react';

export type StepType = 'email' | 'whatsapp_send' | 'whatsapp' | 'task' | 'wait' | 'assign' | 'status' | 'check' | 'stop';
export interface Step {
  id: string;
  type: StepType;
  subject?: string;
  body?: string;
  message?: string;
  title?: string;
  note?: string;
  amount?: number | string;
  unit?: 'minutes' | 'hours' | 'days';
  userId?: string;
  status?: string;
  check?: string;
  value?: string;
  // whatsapp_send: the approved text, and what goes into its places
  name?: string;
  language?: string;
  fields?: string[];
  named?: boolean;
  values?: string[];
  yes?: Step[];
  no?: Step[];
}
export interface Trigger {
  event: 'new_lead' | 'status_change';
  sources: string[];
  status: string;
}
export interface Flow {
  id: string;
  name: string;
  isOn: boolean;
  trigger: Trigger;
  steps: Step[];
  stopWhenClosed: boolean;
  counts: { running: number; done: number; stopped: number; failed: number };
}
export interface Person {
  id: string;
  name: string;
  role: string;
}

export const STAGES: [string, string][] = [['new', 'New'], ['contacted', 'Contacted'], ['qualified', 'Qualified'], ['quoted', 'Quoted'], ['won', 'Won'], ['lost', 'Lost']];
export const SOURCES: [string, string][] = [['indiamart', 'IndiaMART'], ['web', 'Website'], ['whatsapp', 'WhatsApp'], ['meta', 'Facebook and Instagram'], ['manual', 'Added by hand']];
export const CHECKS: [string, string][] = [
  ['not_contacted', 'Nobody has contacted the customer yet'], ['status_is', 'The lead is in the stage'], ['status_not', 'The lead is not in the stage'],
  ['has_email', 'The lead has an email address'], ['wa_answered', 'The customer answered on WhatsApp'], ['source_is', 'The lead came from'], ['value_over', 'The deal value is more than'],
];
export const DETAILS: [string, string][] = [
  ['name', 'Customer name'], ['company', 'Customer company'], ['product', 'Product'], ['quantity', 'Quantity'], ['lead_number', 'Lead number'], ['assigned', 'Sales person'], ['my_company', 'My company'], ['my_phone', 'My phone'],
];
const labelOf = (list: [string, string][], key?: string) => list.find(([k]) => k === key)?.[1] || key || '';

export const KINDS: Record<StepType, { label: string; hint: string; icon: LucideIcon; tone: string }> = {
  email: { label: 'Send email', hint: 'From your company address', icon: Mail, tone: 'bg-blue-100 text-blue-700 dark:bg-blue-500/20 dark:text-blue-300' },
  whatsapp_send: { label: 'Send WhatsApp', hint: 'By itself, from your own number', icon: Send, tone: 'bg-green-100 text-green-800 dark:bg-green-500/20 dark:text-green-300' },
  whatsapp: { label: 'WhatsApp task', hint: 'Message ready, your team presses Send', icon: MessageCircle, tone: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300' },
  task: { label: 'Make a task', hint: 'For the sales person of the lead', icon: ListTodo, tone: 'bg-violet-100 text-violet-700 dark:bg-violet-500/20 dark:text-violet-300' },
  wait: { label: 'Wait', hint: 'Minutes, hours or days', icon: Clock, tone: 'bg-slate-200 text-slate-700 dark:bg-slate-500/25 dark:text-slate-200' },
  check: { label: 'Check the lead', hint: 'Do one thing if yes, another if no', icon: GitBranch, tone: 'bg-orange-100 text-orange-700 dark:bg-orange-500/20 dark:text-orange-300' },
  assign: { label: 'Assign to a person', hint: 'Or share leads out evenly', icon: UserPlus, tone: 'bg-cyan-100 text-cyan-800 dark:bg-cyan-500/20 dark:text-cyan-300' },
  status: { label: 'Change the stage', hint: 'For example to Contacted', icon: Flag, tone: 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300' },
  stop: { label: 'Stop here', hint: 'Nothing more happens', icon: StopCircle, tone: 'bg-red-100 text-red-700 dark:bg-red-500/20 dark:text-red-300' },
};

const newId = () => Math.random().toString(36).slice(2, 10);
export const newStep = (type: StepType): Step => ({
  id: newId(), type,
  ...(type === 'email' ? { subject: '', body: 'Dear {name},\n\n\n\nRegards,\n{assigned}' }
    : type === 'whatsapp_send' ? { name: '', language: '', body: '', fields: [], named: false, values: [] }
    : type === 'whatsapp' ? { message: 'Hello {name}, ' }
    : type === 'task' ? { title: 'Call {name}', note: '' }
    : type === 'wait' ? { amount: 1, unit: 'days' as const }
    : type === 'assign' ? { userId: '' }
    : type === 'status' ? { status: 'contacted' }
    : type === 'check' ? { check: 'not_contacted', value: '', yes: [], no: [] }
    : {}),
});

/** One line that tells what the step does */
export function summary(s: Step, people: Person[]): string {
  switch (s.type) {
    case 'email':
      return s.subject || '';
    case 'whatsapp':
      return s.message || '';
    case 'whatsapp_send':
      return (s.body || '').replace(/\{\{\s*(\w+)\s*\}\}/g, (all, f) => s.values?.[(s.fields || []).indexOf(f)] || all);
    case 'task':
      return s.title || '';
    case 'wait':
      return `${s.amount || '?'} ${Number(s.amount) === 1 ? s.unit?.slice(0, -1) : s.unit}`;
    case 'assign':
      return s.userId ? people.find((p) => p.id === s.userId)?.name || 'This person is no longer active' : 'Sales person with the fewest open leads';
    case 'status':
      return labelOf(STAGES, s.status);
    case 'check':
      return `${labelOf(CHECKS, s.check)}${s.check === 'status_is' || s.check === 'status_not' ? ` ${labelOf(STAGES, s.value)}` : s.check === 'source_is' ? ` ${labelOf(SOURCES, s.value)}` : s.check === 'value_over' ? ` ₹${Number(s.value || 0).toLocaleString('en-IN')}` : ''}?`;
    default:
      return '';
  }
}
export const triggerText = (t: Trigger) =>
  t.event === 'status_change' ? `A lead moves to ${labelOf(STAGES, t.status)}` : t.sources.length ? `A new lead comes from ${t.sources.map((s) => labelOf(SOURCES, s)).join(', ')}` : 'A new lead comes in';

export const isEmpty = (s: Step) =>
  (s.type === 'email' && (!s.subject?.trim() || !s.body?.trim())) || (s.type === 'whatsapp' && !s.message?.trim()) || (s.type === 'whatsapp_send' && (!s.name || (s.fields || []).some((_, i) => !s.values?.[i]?.trim()))) || (s.type === 'task' && !s.title?.trim()) ||
  (s.type === 'wait' && !(Number(s.amount) >= 1)) || (s.type === 'check' && s.check === 'value_over' && !(Number(s.value) > 0));

export const allSteps = (steps: Step[]): Step[] => steps.flatMap((s) => [s, ...allSteps(s.yes || []), ...allSteps(s.no || [])]);
export const findStep = (steps: Step[], id: string) => allSteps(steps).find((s) => s.id === id);

// ─── Changing the list. A list is named '' (the main one) or '<check id>:yes' / '<check id>:no'. ───────────

function inList(steps: Step[], list: string, change: (l: Step[]) => Step[]): Step[] {
  if (!list) return change(steps);
  return steps.map((s) => {
    if (s.type !== 'check') return s;
    if (list === `${s.id}:yes`) return { ...s, yes: change(s.yes || []) };
    if (list === `${s.id}:no`) return { ...s, no: change(s.no || []) };
    return { ...s, yes: inList(s.yes || [], list, change), no: inList(s.no || [], list, change) };
  });
}
export const insertStep = (steps: Step[], list: string, at: number, step: Step) => inList(steps, list, (l) => [...l.slice(0, at), step, ...l.slice(at)]);
export const moveStep = (steps: Step[], list: string, at: number, by: 1 | -1) =>
  inList(steps, list, (l) => {
    const out = [...l];
    const to = at + by;
    if (to < 0 || to >= out.length) return l;
    [out[at], out[to]] = [out[to], out[at]];
    return out;
  });
export const changeStep = (steps: Step[], id: string, patch: Partial<Step>): Step[] =>
  steps.map((s) => (s.id === id ? { ...s, ...patch } : s.type === 'check' ? { ...s, yes: changeStep(s.yes || [], id, patch), no: changeStep(s.no || [], id, patch) } : s));
export const removeStep = (steps: Step[], id: string): Step[] =>
  steps.filter((s) => s.id !== id).map((s) => (s.type === 'check' ? { ...s, yes: removeStep(s.yes || [], id), no: removeStep(s.no || [], id) } : s));

// ─── Ready-made flows ───────────────────────────────────────────────────────────────────────────────────────

type Draft = Omit<Flow, 'id' | 'isOn' | 'counts'>;
const step = (type: StepType, more: Partial<Step> = {}): Step => ({ ...newStep(type), ...more });
export const READY: { title: string; text: string; make: () => Draft }[] = [
  {
    title: 'Thank you and follow up',
    text: 'Thanks every new customer by email, then reminds your team to call if nobody did.',
    make: () => ({
      name: 'Thank you and follow up', stopWhenClosed: true, trigger: { event: 'new_lead', sources: [], status: '' },
      steps: [
        step('email', { subject: 'Thank you for your enquiry, {name}', body: 'Dear {name},\n\nThank you for your enquiry about {product}. {assigned} will contact you soon with the details and the price.\n\nIf it is urgent, please call us on {my_phone}.' }),
        step('wait', { amount: 1, unit: 'days' }),
        step('check', {
          check: 'not_contacted',
          yes: [step('task', { title: 'Call {name} about {product}', note: 'The customer asked yesterday and nobody has called yet.' })],
          no: [],
        }),
      ],
    }),
  },
  {
    title: 'Quotation follow-up',
    text: 'Two days after a quotation, asks the customer if they have questions. Later your team gets a call task.',
    make: () => ({
      name: 'Quotation follow-up', stopWhenClosed: true, trigger: { event: 'status_change', sources: [], status: 'quoted' },
      steps: [
        step('wait', { amount: 2, unit: 'days' }),
        step('email', { subject: 'Your quotation from {my_company}', body: 'Dear {name},\n\nWe sent you our quotation for {product}. Do you have any questions, or would you like a change? Just reply to this email.\n\nRegards,\n{assigned}' }),
        step('wait', { amount: 3, unit: 'days' }),
        step('task', { title: 'Call {name} about the quotation', note: 'The quotation is 5 days old and the lead is still open.' }),
      ],
    }),
  },
  {
    title: 'WhatsApp hello',
    text: 'For leads without email: your team gets a task with the WhatsApp message ready to send.',
    make: () => ({
      name: 'WhatsApp hello', stopWhenClosed: true, trigger: { event: 'new_lead', sources: [], status: '' },
      steps: [
        step('check', {
          check: 'has_email', yes: [],
          no: [step('whatsapp', { message: 'Hello {name}, thank you for your enquiry about {product}. This is {assigned} from {my_company}. When can I call you?' })],
        }),
      ],
    }),
  },
  { title: 'Empty flow', text: 'Start from nothing and add your own steps.', make: () => ({ name: 'My flow', stopWhenClosed: true, trigger: { event: 'new_lead', sources: [], status: '' }, steps: [] }) },
];
