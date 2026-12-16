import { describe, expect, it } from 'vitest';
import { leadMove as server } from '../../apps/api/src/leads/lead-stage.util';
import { leadMove as board } from '../../apps/web/src/utils/leadStages';

const ALL = ['new', 'contacted', 'qualified', 'quoted', 'won', 'lost'];
const sales = { admin: false };
describe('moving a lead', () => {
  it('never back to New', () => ALL.forEach((from) => expect(server(from, 'new', { admin: true }).kind).toBe('no')));
  it('forward freely, also over several stages', () => {
    for (const [a, b] of [['new', 'contacted'], ['new', 'won'], ['contacted', 'quoted'], ['quoted', 'won']]) expect(server(a, b, sales).kind).toBe('free');
  });
  it('back, or out of Lost, only with a reason', () => {
    for (const [a, b] of [['quoted', 'qualified'], ['quoted', 'contacted'], ['lost', 'contacted'], ['lost', 'won']]) expect(server(a, b, sales).kind).toBe('reason');
  });
  it('out of Won only for an administrator, and never with an order', () => {
    expect(server('won', 'quoted', sales).kind).toBe('no');
    expect(server('won', 'lost', sales).kind).toBe('no');
    expect(server('won', 'quoted', { admin: true }).kind).toBe('reason');
    expect(server('won', 'lost', { admin: true }).kind).toBe('lost');
    expect(server('won', 'quoted', { admin: true, hasOrder: true }).kind).toBe('no');
  });
  it('the board and the server say the same', () => {
    for (const from of ALL) for (const to of ALL) for (const admin of [true, false]) for (const hasOrder of [true, false]) expect(board(from, to, { admin, hasOrder })).toEqual(server(from, to, { admin, hasOrder }));
  });
});
