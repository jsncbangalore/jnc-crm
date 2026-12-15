/**
 * The steps of a lead flow: checking what people enter, turning the steps into a plain list the engine walks,
 * and filling in the customer's details. No database here, so every rule can be tested on its own.
 */
import { BadRequestException } from '@nestjs/common';
import { randomUUID } from 'crypto';

export const STATUSES = ['new', 'contacted', 'qualified', 'quoted', 'won', 'lost'] as const;
export const SOURCES = ['indiamart', 'web', 'whatsapp', 'meta', 'manual'] as const;
/** Names a lead can be stored under, for each source a person can choose */
const ALSO: Record<string, string> = { facebook_lead_ads: 'meta', instagram_lead_ads: 'meta', website_demo: 'web', public_contact_form: 'web' };
export const sourceOf = (stored: string) => ALSO[stored] || stored;
export const MAX_STEPS = 30;
const MAX_DEPTH = 3;
const MAX_WAIT_MINUTES = 90 * 24 * 60;

export type WaitUnit = 'minutes' | 'hours' | 'days';
export type CheckKind = 'status_is' | 'status_not' | 'not_contacted' | 'has_email' | 'source_is' | 'value_over' | 'wa_answered';
export type Step =
  | { id: string; type: 'email'; subject: string; body: string }
  | { id: string; type: 'whatsapp'; message: string } // a task: a person presses Send
  | { id: string; type: 'whatsapp_send'; name: string; language: string; body: string; fields: string[]; named: boolean; values: string[] } // an approved text, sent by itself
  | { id: string; type: 'task'; title: string; note: string }
  | { id: string; type: 'wait'; amount: number; unit: WaitUnit }
  | { id: string; type: 'assign'; userId: string } // '' = the sales person with the fewest open leads
  | { id: string; type: 'status'; status: string }
  | { id: string; type: 'check'; check: CheckKind; value: string; yes: Step[]; no: Step[] }
  | { id: string; type: 'stop' };

export interface Trigger {
  event: 'new_lead' | 'status_change';
  sources: string[]; // new_lead: empty = every source
  status: string; // status_change: the stage the lead moves to
}

/** The details people may put in a message, with what is written when the lead has none */
export const FIELDS: Record<string, string> = {
  name: 'Customer', company: 'your company', product: 'your enquiry', quantity: '', lead_number: '', assigned: 'our team', my_company: '', my_phone: '',
};
export type Details = Partial<Record<keyof typeof FIELDS, string | null>>;

export const fill = (text: string, details: Details) =>
  text.replace(/\{(\w+)\}/g, (all, key: string) => (key in FIELDS ? String(details[key] || FIELDS[key]).trim() : all));

const bad = (message: string): never => {
  throw new BadRequestException(message);
};
const one = <T extends string>(value: unknown, allowed: readonly T[], message: string): T =>
  (allowed as readonly unknown[]).includes(value) ? (value as T) : bad(message);

function words(value: unknown, what: string, max: number, required = true): string {
  const text = typeof value === 'string' ? value.trim() : '';
  if (required && !text) bad(`${what} is empty.`);
  if (text.length > max) bad(`${what} is too long (at most ${max} letters).`);
  for (const [all, key] of text.matchAll(/\{([^{}]*)\}/g)) if (!(key in FIELDS)) bad(`${what}: ${all} is not a detail we know. Use the buttons to add details.`);
  return text;
}

export const waitMinutes = (s: { amount: number; unit: WaitUnit }) => s.amount * { minutes: 1, hours: 60, days: 1440 }[s.unit];

/** Returns clean steps, or says in plain words what is wrong */
export function cleanSteps(input: unknown): Step[] {
  let count = 0;
  const ids = new Set<string>();
  const read = (list: unknown, depth: number): Step[] => {
    if (!Array.isArray(list)) return bad('The steps could not be read.');
    if (depth > MAX_DEPTH) bad('A check can be inside another check, but not deeper than that.');
    return list.map((raw: any, i): Step => {
      if (++count > MAX_STEPS) bad(`A flow can have at most ${MAX_STEPS} steps.`);
      let id = typeof raw?.id === 'string' && /^[\w-]{1,40}$/.test(raw.id) ? raw.id : randomUUID();
      if (ids.has(id)) id = randomUUID();
      ids.add(id);
      switch (raw?.type) {
        case 'email':
          return { id, type: 'email', subject: words(raw.subject, 'The email subject', 200).replace(/[\r\n]+/g, ' '), body: words(raw.body, 'The email message', 5000) };
        case 'whatsapp':
          return { id, type: 'whatsapp', message: words(raw.message, 'The WhatsApp message', 1000) };
        case 'whatsapp_send': {
          const name = typeof raw.name === 'string' && /^[a-z0-9_]{1,512}$/.test(raw.name) ? raw.name : bad('Choose an approved WhatsApp text.');
          const language = typeof raw.language === 'string' && /^[a-zA-Z_]{2,10}$/.test(raw.language) ? raw.language : bad('Choose an approved WhatsApp text.');
          const fields = Array.isArray(raw.fields) && raw.fields.length <= 20 && raw.fields.every((f: unknown) => typeof f === 'string' && /^\w{1,60}$/.test(f)) ? (raw.fields as string[]) : bad('Choose the WhatsApp text again.');
          const values = fields.map((f, n) => words(raw.values?.[n], `The WhatsApp detail {{${f}}}`, 300));
          return { id, type: 'whatsapp_send', name, language, body: String(raw.body ?? '').slice(0, 2000), fields, named: raw.named === true, values };
        }
        case 'task':
          return { id, type: 'task', title: words(raw.title, 'The task', 200), note: words(raw.note, 'The task note', 1000, false) };
        case 'wait': {
          const amount = Number(raw.amount);
          const unit = one(raw.unit, ['minutes', 'hours', 'days'] as const, 'Choose minutes, hours or days for the wait.');
          if (!Number.isInteger(amount) || amount < 1) bad('Enter how long to wait, as a whole number.');
          if (waitMinutes({ amount, unit }) > MAX_WAIT_MINUTES) bad('A wait can be at most 90 days.');
          return { id, type: 'wait', amount, unit };
        }
        case 'assign':
          return { id, type: 'assign', userId: typeof raw.userId === 'string' ? raw.userId.slice(0, 64) : '' };
        case 'status':
          return { id, type: 'status', status: one(raw.status, STATUSES, 'Choose the stage to move the lead to.') };
        case 'check': {
          const check = one(raw.check, ['status_is', 'status_not', 'not_contacted', 'has_email', 'source_is', 'value_over', 'wa_answered'] as const, 'Choose what to check.');
          let value = String(raw.value ?? '').trim();
          if (check === 'status_is' || check === 'status_not') value = one(value, STATUSES, 'Choose the stage to check.');
          else if (check === 'source_is') value = one(value, SOURCES, 'Choose the source to check.');
          else if (check === 'value_over') {
            if (!(Number(value) > 0)) bad('Enter the amount to check.');
            value = String(Number(value));
          } else value = '';
          return { id, type: 'check', check, value, yes: read(raw.yes ?? [], depth + 1), no: read(raw.no ?? [], depth + 1) };
        }
        case 'stop':
          if (i < list.length - 1) bad('"Stop" must be the last step, because nothing runs after it.');
          return { id, type: 'stop' };
        default:
          return bad('One step is not known. Remove it and add it again.');
      }
    });
  };
  return read(input, 1);
}

export function cleanTrigger(input: any): Trigger {
  const event = one(input?.event, ['new_lead', 'status_change'] as const, 'Choose when the flow starts.');
  const sources = event === 'new_lead' && Array.isArray(input.sources) ? [...new Set(input.sources.map((s: unknown) => one(s, SOURCES, 'One lead source is not known.')))] as string[] : [];
  return { event, sources, status: event === 'status_change' ? one(input.status, STATUSES, 'Choose the stage that starts the flow.') : '' };
}

export const everyStep = (steps: Step[]): Step[] => steps.flatMap((s) => (s.type === 'check' ? [s, ...everyStep(s.yes), ...everyStep(s.no)] : [s]));

/** A plain list: a check jumps to its "no" steps, and after "yes" the "no" steps are passed over. Both sides then go on together. */
export type Op = { op: 'step'; step: Exclude<Step, { type: 'check' }> } | { op: 'check'; step: Extract<Step, { type: 'check' }>; no: number } | { op: 'jump'; to: number };
export function plan(steps: Step[]): Op[] {
  const out: Op[] = [];
  const add = (list: Step[]) => {
    for (const step of list) {
      if (step.type !== 'check') {
        out.push({ op: 'step', step });
        continue;
      }
      const check = { op: 'check' as const, step, no: 0 };
      out.push(check);
      add(step.yes);
      const jump = { op: 'jump' as const, to: 0 };
      out.push(jump);
      check.no = out.length;
      add(step.no);
      jump.to = out.length;
    }
  };
  add(steps);
  return out;
}

export interface LeadFacts {
  status: string;
  source: string;
  customerEmail?: string | null;
  estimatedValue?: number | null;
  contacted: boolean;
  answered?: boolean; // the customer wrote on WhatsApp
}
export function checkPasses(step: { check: CheckKind; value: string }, lead: LeadFacts): boolean {
  switch (step.check) {
    case 'status_is':
      return lead.status === step.value;
    case 'status_not':
      return lead.status !== step.value;
    case 'not_contacted':
      return !lead.contacted;
    case 'has_email':
      return Boolean(lead.customerEmail?.trim());
    case 'wa_answered':
      return Boolean(lead.answered);
    case 'source_is':
      return sourceOf(lead.source) === step.value;
    case 'value_over':
      return (lead.estimatedValue || 0) > Number(step.value);
  }
}

export const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
/** A plain letter from the company: what people typed, nothing that looks like advertising */
export const letter = (body: string, company: string, phone: string) =>
  `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.6;color:#1e293b;max-width:600px">${escapeHtml(body).replace(/\r?\n/g, '<br>')}<p style="margin-top:24px;color:#475569">${escapeHtml(company)}${phone ? `<br>${escapeHtml(phone)}` : ''}</p></div>`;

/** Opens WhatsApp with the message ready; the person presses Send */
export function whatsappLink(phone: string, message: string): string | null {
  let digits = (phone || '').replace(/\D/g, '').replace(/^0+/, '');
  if (digits.length === 10) digits = `91${digits}`;
  return digits.length >= 11 && digits.length <= 15 ? `https://wa.me/${digits}?text=${encodeURIComponent(message)}` : null;
}
