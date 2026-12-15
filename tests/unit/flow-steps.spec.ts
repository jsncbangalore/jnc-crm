import { describe, it, expect } from 'vitest';
import { checkPasses, cleanSteps, cleanTrigger, fill, letter, plan, waitMinutes, whatsappLink } from '../../apps/api/src/flows/flow-steps';

const email = { type: 'email', subject: 'Hello {name}', body: 'About {product}' };
const task = (title: string) => ({ type: 'task', title, note: '' });
const says = (steps: unknown) => {
  try {
    cleanSteps(steps);
    return 'ok';
  } catch (e: any) {
    return e.message as string;
  }
};

describe('Lead flows: checking the steps', () => {
  it('keeps good steps and gives each its own id', () => {
    const steps = cleanSteps([{ id: 'a', ...email }, { id: 'a', ...task('Call') }, { type: 'wait', amount: 2, unit: 'days', extra: 1 }]);
    expect(new Set(steps.map((s) => s.id)).size).toBe(3);
    expect(steps[2]).not.toHaveProperty('extra');
  });

  it('says in plain words what is wrong', () => {
    expect(says([{ ...email, subject: ' ' }])).toBe('The email subject is empty.');
    expect(says([{ ...email, body: 'Dear {nam}' }])).toContain('{nam} is not a detail we know');
    expect(says([{ type: 'wait', amount: 0, unit: 'days' }])).toContain('how long to wait');
    expect(says([{ type: 'wait', amount: 91, unit: 'days' }])).toContain('90 days');
    expect(says([{ type: 'status', status: 'sold' }])).toContain('Choose the stage');
    expect(says([{ type: 'stop' }, task('Call')])).toContain('"Stop" must be the last step');
    expect(says([{ type: 'fly' }])).toContain('not known');
    expect(says('x')).toContain('could not be read');
    expect(says(Array.from({ length: 31 }, () => task('Call')))).toContain('at most 30 steps');
  });

  it('keeps line breaks out of the subject, so nobody can add mail headers', () => {
    expect((cleanSteps([{ ...email, subject: 'Hi\r\nBcc: x@y.z' }])[0] as any).subject).toBe('Hi Bcc: x@y.z');
  });

  it('checks the start of the flow', () => {
    expect(cleanTrigger({ event: 'new_lead', sources: ['web', 'web'], status: 'won' })).toEqual({ event: 'new_lead', sources: ['web'], status: '' });
    expect(cleanTrigger({ event: 'status_change', status: 'quoted' }).status).toBe('quoted');
    expect(() => cleanTrigger({ event: 'status_change' })).toThrow();
    expect(() => cleanTrigger({ event: 'full_moon' })).toThrow();
  });
});

describe('Lead flows: the order of the steps', () => {
  const walk = (steps: any[], answers: Record<string, boolean>) => {
    const ops = plan(cleanSteps(steps));
    const seen: string[] = [];
    for (let at = 0; at < ops.length; ) {
      const op = ops[at];
      if (op.op === 'jump') at = op.to;
      else if (op.op === 'check') at = answers[op.step.value] ? at + 1 : op.no;
      else {
        seen.push((op.step as any).title);
        at++;
      }
    }
    return seen.join(' ');
  };
  const check = (value: string, yes: any[], no: any[]) => ({ type: 'check', check: 'status_is', value, yes, no });

  it('does only one side of a check, then both go on', () => {
    const steps = [task('A'), check('won', [task('B')], [task('C'), task('D')]), task('E')];
    expect(walk(steps, { won: true })).toBe('A B E');
    expect(walk(steps, { won: false })).toBe('A C D E');
  });
  it('works with an empty side and with a check inside a check', () => {
    const steps = [check('won', [], [check('lost', [task('B')], [])]), task('E')];
    expect(walk(steps, { won: true })).toBe('E');
    expect(walk(steps, { lost: true })).toBe('B E');
    expect(walk(steps, {})).toBe('E');
  });
});

describe('Lead flows: messages', () => {
  it('fills in details, with a fitting word when one is missing', () => {
    expect(fill('Dear {name}, about {product} ({quantity}). {assigned}', { name: 'Ravi', quantity: '4 Nos' })).toBe('Dear Ravi, about your enquiry (4 Nos). our team');
  });
  it('shows what a customer typed as text, never as code', () => {
    expect(letter(fill('Dear {name}\nHi', { name: '<img src=x onerror=alert(1)>' }), 'A & B', '')).not.toContain('<img');
    expect(letter('a\nb', 'X', '')).toContain('a<br>b');
  });
  it('makes a WhatsApp link only for a real number', () => {
    expect(whatsappLink('98765 43210', 'Hi & bye')).toBe('https://wa.me/919876543210?text=Hi%20%26%20bye');
    expect(whatsappLink('+919876543210', 'a')).toContain('/919876543210?');
    expect(whatsappLink('12345', 'a')).toBeNull();
  });
  it('checks the lead', () => {
    const lead = { status: 'new', source: 'web', customerEmail: ' ', estimatedValue: 5000, contacted: false };
    expect(checkPasses({ check: 'not_contacted', value: '' }, lead)).toBe(true);
    expect(checkPasses({ check: 'has_email', value: '' }, lead)).toBe(false);
    expect(checkPasses({ check: 'value_over', value: '4999' }, lead)).toBe(true);
    expect(checkPasses({ check: 'status_not', value: 'new' }, lead)).toBe(false);
    expect(waitMinutes({ amount: 2, unit: 'hours' })).toBe(120);
  });
});
