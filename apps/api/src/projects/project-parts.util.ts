import { BadRequestException } from '@nestjs/common';
import { roundQty } from '../inventory/stock.service';

const MAX_PARTS = 2000;

export interface PartLine {
  skuId: string;
  groupName: string;
  quantity: number;
}

/** Adds lines to a project's parts list. The same item in the same group is one line. */
export async function addPartLines(tx: any, projectId: string, lines: PartLine[], mode: 'add' | 'set' = 'add'): Promise<number> {
  const key = (l: PartLine) => `${l.skuId}|${l.groupName.toLowerCase()}`;
  const sums = new Map<string, PartLine>();
  for (const l of lines) {
    const there = sums.get(key(l));
    if (there) there.quantity = roundQty(there.quantity + l.quantity);
    else sums.set(key(l), { skuId: l.skuId, groupName: l.groupName, quantity: l.quantity });
  }
  await tx.project.update({ where: { id: projectId }, data: { updatedAt: new Date() } }); // lock
  const rows: any[] = await tx.projectPart.findMany({ where: { projectId } });
  const old = new Map(rows.map((r) => [key(r), r]));
  const fresh: any[] = [];
  const now = Date.now();
  for (const [k, l] of sums) {
    const there = old.get(k);
    // One millisecond apart keeps the order of the list
    if (!there) fresh.push({ projectId, ...l, createdAt: new Date(now + fresh.length) });
    else await tx.projectPart.update({ where: { id: there.id }, data: { quantity: mode === 'set' ? l.quantity : roundQty(there.quantity + l.quantity) } });
  }
  if (rows.length + fresh.length > MAX_PARTS) throw new BadRequestException(`A project can have ${MAX_PARTS} components at most.`);
  if (fresh.length) await tx.projectPart.createMany({ data: fresh });
  return sums.size;
}
