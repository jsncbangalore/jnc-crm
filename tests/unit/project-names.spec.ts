import { describe, expect, it } from 'vitest';
import { checkProjectId, isGeneralProject, looseName, projectNameFor } from '../../apps/api/src/projects/project-link.util';

/** Like Postgres: "insensitive" also treats _ and % in the searched name as wildcards */
function fakeDb(names: string[]) {
  const rows = names.map((name, i) => ({ id: 'p' + i, tenantId: 't1', name }));
  return {
    rows,
    project: {
      findMany: async ({ where }: any) => {
        const pattern = new RegExp('^' + where.name.equals.replace(/_/g, '.').replace(/%/g, '.*') + '$', 'i');
        return rows.filter((r) => r.tenantId === where.tenantId && pattern.test(r.name));
      },
      createMany: async ({ data }: any) => rows.push(...data.map((d: any) => ({ id: 'new', ...d }))),
      findFirst: async ({ where }: any) => rows.find((r) => r.id === where.id && r.tenantId === where.tenantId) || null,
    },
  };
}

describe('Project names on bills and stock', () => {
  it('uses the spelling of the real project', async () => {
    const db = fakeDb(['Metro Hub']);
    expect(await projectNameFor(db, 't1', '  metro HUB ')).toBe('Metro Hub');
    expect(db.rows).toHaveLength(1);
  });

  it('makes a project for a new name, and does not mix up _ with another letter', async () => {
    const db = fakeDb(['SiteXA']);
    expect(await projectNameFor(db, 't1', 'Site_A')).toBe('Site_A');
    expect(db.rows.map((r) => r.name)).toEqual(['SiteXA', 'Site_A']);
  });

  it('makes no project for general stock', async () => {
    const db = fakeDb([]);
    expect(await projectNameFor(db, 't1', 'General Inventory')).toBe('General Inventory');
    expect(db.rows).toHaveLength(0);
    expect(isGeneralProject(' general ')).toBe(true);
    expect(isGeneralProject('General Daily Activities')).toBe(false);
  });

  it('sees that Metro Hub, Metro-Hub and metrohub look alike', () => {
    expect(new Set(['Metro Hub', 'Metro-Hub', 'metrohub'].map(looseName)).size).toBe(1);
  });

  it('refuses a project of another company', async () => {
    const db = fakeDb(['A']);
    expect(await checkProjectId(db, 't1', undefined)).toBeUndefined();
    expect(await checkProjectId(db, 't1', '')).toBeNull();
    expect(await checkProjectId(db, 't1', 'p0')).toBe('p0');
    await expect(checkProjectId(db, 't2', 'p0')).rejects.toThrow('not found');
  });
});
