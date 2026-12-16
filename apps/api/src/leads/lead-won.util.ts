import type { Prisma, PrismaClient } from '@prisma/client';
import { moveTitle } from './lead-stage.util';

/**
 * The customer bought: the lead moves to Won, with a line in its timeline.
 * Returns false when it was Won already (or is gone). The caller starts the flows, after its transaction.
 */
export async function moveLeadToWon(db: PrismaClient | Prisma.TransactionClient, tenantId: string, leadId: string, userId: string, why: string): Promise<boolean> {
  const lead = await db.lead.findFirst({ where: { id: leadId, tenantId, deletedAt: null, status: { not: 'won' } }, select: { status: true } });
  if (!lead) return false;
  const { count } = await db.lead.updateMany({ where: { id: leadId, tenantId, status: lead.status }, data: { status: 'won', lostReason: null, lastActivityAt: new Date() } });
  if (!count) return false;
  await db.statusHistory.create({ data: { entityType: 'lead', entityId: leadId, fromStatus: lead.status, toStatus: 'won', changedById: userId, note: why } });
  await db.leadActivity.create({ data: { leadId, userId, type: 'status_change', title: moveTitle(lead.status, 'won'), description: why, isCompleted: true, completedAt: new Date() } });
  return true;
}
