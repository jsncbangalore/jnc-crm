/** In-memory stand-in for Prisma, so stock and bill tests run without a database. */
export type Row = Record<string, any>;

/** Small generic table store: enough of Prisma's where/data for the bill and stock code. */
export function makeDb() {
  const tables: Record<string, Row[]> = {};
  let seq = 0;
  const same = (a: any, b: any) => (a instanceof Date && b instanceof Date ? a.getTime() === b.getTime() : a === b);
  const test = (row: Row, where: any = {}): boolean =>
    Object.entries(where).every(([k, cond]: [string, any]) => {
      if (cond === undefined) return true;
      if (k === 'OR') return cond.some((c: any) => test(row, c));
      if (k === 'AND') return cond.every((c: any) => test(row, c));
      const v = row[k] ?? null;
      if (cond && typeof cond === 'object' && !(cond instanceof Date)) {
        if ('equals' in cond) return String(v ?? '').toLowerCase() === String(cond.equals).toLowerCase();
        if ('not' in cond) return v !== cond.not;
        if ('gt' in cond) return v > cond.gt;
        if ('in' in cond) return cond.in.includes(v);
        return test({ ...row, ...Object.values(cond)[0] as any }, cond); // compound unique keys
      }
      return same(v, cond);
    });
  const table = (name: string) => {
    const rows = (tables[name] ||= []);
    const withAlloc = (r: Row | null | undefined) =>
      r && name === 'order'
        ? { ...r, lines: (tables.orderLine || []).filter((l) => l.orderId === r.id), shipments: (tables.shipment || []).filter((x) => x.orderId === r.id) }
        : r && name === 'purchaseBill' ? { ...r, allocations: (tables.paymentAllocation || []).filter((a) => a.purchaseBillId === r.id) } : r ? { ...r } : null;
    const apply = (r: Row, data: Row) => {
      for (const [k, v] of Object.entries(data)) {
        if (v === undefined) continue;
        r[k] = v && typeof v === 'object' && 'increment' in v ? r[k] + v.increment : v;
      }
      return { ...r };
    };
    return {
      findFirst: async ({ where }: any) => withAlloc(rows.find((r) => test(r, where))),
      findUnique: async ({ where }: any) => withAlloc(rows.find((r) => test(r, where))),
      findMany: async ({ where }: any = {}) => rows.filter((r) => test(r, where)).map((r) => withAlloc(r)),
      create: async ({ data }: any) => {
        const r = { id: `${name}-${++seq}`, createdAt: new Date(), deletedAt: null, ...data };
        rows.push(r);
        return { ...r };
      },
      update: async ({ where, data }: any) => apply(rows.find((r) => test(r, where))!, data),
      createMany: async ({ data }: any) => {
        for (const d of data) rows.push({ id: `${name}-${++seq}`, createdAt: new Date(), ...d });
        return { count: data.length };
      },
      deleteMany: async ({ where }: any) => {
        const gone = rows.filter((r) => test(r, where));
        for (const r of gone) rows.splice(rows.indexOf(r), 1);
        return { count: gone.length };
      },
      updateMany: async ({ where, data }: any) => ({ count: rows.filter((r) => test(r, where)).map((r) => apply(r, data)).length }),
      upsert: async ({ where, create, update }: any) => {
        const key = Object.values(where)[0] as any;
        const found = rows.find((r) => test(r, key));
        if (found) return apply(found, update);
        const r = { id: `${name}-${++seq}`, createdAt: new Date(), reversalOfId: null, ...create };
        rows.push(r);
        return { ...r };
      },
    };
  };
  const cache: Record<string, any> = {};
  const prisma: any = new Proxy({}, {
    get: (_t, name: string) => {
      if (name === 'then') return undefined;
      if (name === '$transaction') {
        // Roll back on failure, like the real thing
        return async (fn: any) => {
          const copy = Object.fromEntries(Object.entries(tables).map(([k, v]) => [k, v.map((r) => ({ ...r }))]));
          try {
            return await fn(prisma);
          } catch (e) {
            for (const k of Object.keys(tables)) tables[k].splice(0, tables[k].length, ...(copy[k] || []));
            throw e;
          }
        };
      }
      return (cache[name] ||= table(name));
    },
  });
  return { prisma, t: (name: string) => (tables[name] ||= []) };
}
