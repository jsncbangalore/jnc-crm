import { PrismaService } from '../prisma/prisma.service';
import { ROLE_RANKS, normalizeRole } from '../common/roles-permissions';

/**
 * Who may see whose daily work. It only ever goes down the ladder:
 *  - administrators (and the platform) see everyone in the company
 *  - sub-administrators, project managers and developer leads see themselves and the roles below them
 *  - everyone else sees only their own work
 * The web page follows the same rule: apps/web/src/pages/daily/dailyHelpers.ts
 */
const SEE_EVERYONE = ['platform_super_admin', 'platform_admin', 'administrator'];
const SEE_BELOW = ['sub_administrator', 'project_manager', 'developer_lead'];
export const MANAGER_ROLES = [...SEE_EVERYONE, ...SEE_BELOW];

type Viewer = { id: string; role?: string | null };

export function canSeeWork(viewer: Viewer, person: Viewer): boolean {
  if (viewer.id === person.id) return true;
  const role = normalizeRole(viewer.role);
  if (SEE_EVERYONE.includes(role)) return true;
  return SEE_BELOW.includes(role) && ROLE_RANKS[normalizeRole(person.role)] < ROLE_RANKS[role];
}

/** The people whose work this person may see, or null for everyone. People who left the company are included. */
export async function visibleWorkUserIds(prisma: PrismaService, tenantId: string, viewer: Viewer): Promise<string[] | null> {
  const role = normalizeRole(viewer.role);
  if (SEE_EVERYONE.includes(role)) return null;
  if (!SEE_BELOW.includes(role)) return [viewer.id];
  const users = await prisma.user.findMany({ where: { tenantId }, select: { id: true, role: true } });
  return [...new Set([viewer.id, ...users.filter((u) => canSeeWork(viewer, u)).map((u) => u.id)])];
}
