import { describe, it, expect } from 'vitest';
import { canSeeWork as onServer } from '../../apps/api/src/activities/work-visibility';
import { canSeeWork as onPage } from '../../apps/web/src/pages/daily/dailyHelpers';

// From the highest role to the lowest
const LADDER = ['administrator', 'sub_administrator', 'project_manager', 'developer_lead', 'store_inventory_manager', 'finance_specialist', 'accountant', 'sales_representative', 'developer'];
const MANAGERS = LADDER.slice(0, 4);
const p = (id: string, role: string) => ({ id, role });

describe('Daily Activities: work is visible down the ladder, never up', () => {
  for (const viewer of LADDER)
    for (const person of LADDER) {
      const allowed = viewer === 'administrator' || (MANAGERS.includes(viewer) && LADDER.indexOf(viewer) < LADDER.indexOf(person));
      it(`${viewer} ${allowed ? 'sees' : 'does not see'} another ${person}`, () => {
        expect(onServer(p('a', viewer), p('b', person))).toBe(allowed);
        expect(onPage(p('a', viewer), p('b', person))).toBe(allowed);
      });
    }

  it('everyone sees their own work', () => {
    for (const role of LADDER) expect(onServer(p('a', role), p('a', role)) && onPage(p('a', role), p('a', role))).toBe(true);
  });

  it('old role names follow the same rule', () => {
    expect(onServer(p('a', 'sub_admin'), p('b', 'admin'))).toBe(false);
    expect(onServer(p('a', 'admin'), p('b', 'sub_admin'))).toBe(true);
  });
});
