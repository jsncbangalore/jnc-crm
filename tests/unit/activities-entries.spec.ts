import { describe, it, expect } from 'vitest';
import { indiaToday, isActivitiesManager } from '../../apps/api/src/activities/activities.service';

describe('Daily Activities: India calendar day', () => {
  it('uses India time, not the server clock (UTC)', () => {
    // 3 Dec 19:00 UTC = 4 Dec 00:30 India: must already be the 4th
    expect(indiaToday(new Date('2026-12-03T19:00:00Z'))).toBe('2026-12-04');
    // 3 Dec 18:29 UTC = 3 Dec 23:59 India: still the 3rd
    expect(indiaToday(new Date('2026-12-03T18:29:00Z'))).toBe('2026-12-03');
  });

  it('rolls over month and year ends', () => {
    expect(indiaToday(new Date('2026-12-31T18:30:00Z'))).toBe('2027-01-01');
  });
});

describe('Daily Activities: manager roles use the current role names', () => {
  const as = (role: string) => ({ role } as any);

  it('treats admins, sub-admins, PMs and dev leads as managers (old and new names)', () => {
    for (const r of ['administrator', 'admin', 'tenant_admin', 'sub_administrator', 'sub_admin', 'project_manager', 'developer_lead']) {
      expect(isActivitiesManager(as(r))).toBe(true);
    }
  });

  it('treats everyone else as a member who only sees their own rows', () => {
    for (const r of ['developer', 'sales_representative', 'employee', 'accountant', 'finance_specialist', 'store_inventory_manager']) {
      expect(isActivitiesManager(as(r))).toBe(false);
    }
  });
});
