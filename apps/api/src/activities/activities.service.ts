import {
  Injectable,
  ForbiddenException,
  NotFoundException,
  BadRequestException,
  Logger,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ScopedUser } from '../auth/scoping.service';
import { requireTenantId } from '../common/tenant.util';
import { sanitizeHtml } from '../common/html-sanitize.util';
import { normalizeRole, canAccessPage } from '../common/roles-permissions';
import { getEffectivePermissionsForUser } from '../auth/effective-page-access';
import { ProjectsService } from '../projects/projects.service';
import { MANAGER_ROLES, canSeeWork, visibleWorkUserIds } from './work-visibility';

/** Calendar day in India (Asia/Kolkata) as YYYY-MM-DD. The server runs in UTC, so never use new Date() parts directly. */
export function indiaToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/** YYYY-MM-DD for N days before an India calendar day. */
function shiftDay(day: string, deltaDays: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const ENTRY_STATUSES = ['done', 'in_progress', 'blocked'] as const;
const MAX_HOURS_PER_DAY = 24;

// Canonical roles (see common/roles-permissions). Old names (admin, sub_admin, ...) are mapped by normalizeRole.
const PLATFORM_ROLES = ['platform_super_admin', 'platform_admin'];
const PROJECT_EDIT_ROLES = [...PLATFORM_ROLES, 'administrator', 'sub_administrator', 'project_manager'];
const PROJECT_DELETE_ROLES = [...PLATFORM_ROLES, 'administrator', 'sub_administrator'];

const roleOf = (user: ScopedUser) => normalizeRole(user?.role);
export const isActivitiesManager = (user: ScopedUser) => MANAGER_ROLES.includes(roleOf(user));

const userSelect = { id: true, name: true, employeeCode: true, role: true, email: true } as const;

export interface WorkEntryInput {
  workDone?: string;
  hours?: number;
  status?: string;
  remarks?: string | null;
  chargeable?: boolean;
  requestId?: string;
}

@Injectable()
export class ActivitiesService {
  private readonly logger = new Logger(ActivitiesService.name);

  constructor(private prisma: PrismaService, private projects: ProjectsService) {}

  // ─── Projects ────────────────────────────────────────────────────────────────

  async listProjects(user: ScopedUser) {
    const tenantId = requireTenantId(user);
    const today = indiaToday();

    const where = isActivitiesManager(user)
      ? { tenantId, archivedAt: null }
      : {
          tenantId,
          archivedAt: null,
          OR: [
            { assignments: { some: { userId: user.id } } },
            { createdById: user.id },
            { managerId: user.id },
          ],
        };

    const projects = await this.prisma.project.findMany({
      where,
      take: 200,
      orderBy: { createdAt: 'desc' },
      include: {
        createdBy: { select: { id: true, name: true, employeeCode: true, email: true } },
        assignments: { include: { user: { select: userSelect } } },
        _count: { select: { dailyLogs: true, workEntries: true } },
      },
    });

    // Who has entered something today, per project (for "Today: X of Y entered"), only for people this person may see
    const visible = await visibleWorkUserIds(this.prisma, tenantId, user);
    const todayRows = projects.length
      ? await this.prisma.dailyWorkEntry.groupBy({
          by: ['projectId', 'userId'],
          where: { tenantId, workDate: today, projectId: { in: projects.map((p) => p.id) }, ...(visible ? { userId: { in: visible } } : {}) },
        })
      : [];
    const enteredByProject = new Map<string, string[]>();
    for (const r of todayRows) {
      if (!r.projectId) continue;
      const list = enteredByProject.get(r.projectId) || [];
      list.push(r.userId);
      enteredByProject.set(r.projectId, list);
    }

    return projects.map((p) => ({ ...p, todayEnteredUserIds: enteredByProject.get(p.id) || [] }));
  }

  async createProject(user: ScopedUser, dto: { name: string; description?: string; status?: string }) {
    this.requireRole(user, PROJECT_EDIT_ROLES, 'Only Project Managers and Admins can create or edit projects.');
    return this.projects.create(dto, user);
  }

  async updateProject(
    user: ScopedUser,
    id: string,
    dto: { name?: string; description?: string; status?: string },
  ) {
    this.requireRole(user, PROJECT_EDIT_ROLES, 'Only Project Managers and Admins can create or edit projects.');
    return this.projects.update(id, dto, user);
  }

  async deleteProject(user: ScopedUser, id: string) {
    this.requireRole(user, PROJECT_DELETE_ROLES, 'Only Administrators can delete projects.');
    return this.projects.remove(id, user);
  }

  // ─── Member Assignment ───────────────────────────────────────────────────────

  /** Active users who can open the Daily Activities page: yourself and the people whose work you may see. */
  async getAssignableUsers(user: ScopedUser) {
    this.requireRole(user, MANAGER_ROLES, 'Only Admins, Project Managers and Dev Leads can assign members.');
    const tenantId = requireTenantId(user);
    const users = await this.prisma.user.findMany({
      where: { tenantId, isActive: true, deletedAt: null },
      select: userSelect,
      orderBy: { name: 'asc' },
    });
    const withAccess = await Promise.all(
      users.filter((u) => canSeeWork(user, u)).map(async (u) => {
        try {
          const access = await getEffectivePermissionsForUser(this.prisma, { id: u.id, role: u.role, tenantId });
          return canAccessPage(access, 'daily_activities', 'view') ? u : null;
        } catch {
          return null;
        }
      }),
    );
    return withAccess.filter(Boolean);
  }

  async assignMembers(user: ScopedUser, projectId: string, memberIds: string[]) {
    this.requireRole(user, MANAGER_ROLES, 'Only Admins, Project Managers and Dev Leads can assign members.');
    await this.findProjectOrFail(projectId, user);
    const tenantId = requireTenantId(user);

    // You only add or remove people you can see. Anyone above you who is in the project stays in it.
    const visible = await visibleWorkUserIds(this.prisma, tenantId, user);
    const wanted = (memberIds || []).filter((id) => !visible || visible.includes(id));
    const validUsers = wanted.length
      ? await this.prisma.user.findMany({
          where: { id: { in: wanted }, tenantId, deletedAt: null },
          select: { id: true },
        })
      : [];

    await this.prisma.$transaction([
      this.prisma.projectAssignment.deleteMany({ where: { projectId, ...(visible ? { userId: { in: visible } } : {}) } }),
      ...(validUsers.length
        ? [
            this.prisma.projectAssignment.createMany({
              data: validUsers.map((u) => ({ projectId, userId: u.id, assignedById: user.id })),
            }),
          ]
        : []),
    ]);

    return this.prisma.project.findFirst({
      where: { id: projectId, tenantId },
      include: { assignments: { include: { user: { select: userSelect } } } },
    });
  }

  // ─── Daily Work Entries (typed rows; only your own, only today) ───────────────

  async listEntries(
    user: ScopedUser,
    q: { projectId?: string; from?: string; to?: string; userId?: string; mine?: string },
  ) {
    const tenantId = requireTenantId(user);
    const today = indiaToday();
    const to = q.to && DAY_RE.test(q.to) ? q.to : today;
    const from = q.from && DAY_RE.test(q.from) ? q.from : shiftDay(to, -30);
    if (from > to) throw new BadRequestException('"From" date must be on or before "To" date.');

    if (q.projectId) {
      const project = await this.findProjectOrFail(q.projectId, user);
      if (!isActivitiesManager(user)) await this.requireProjectMember(user, project);
    }

    // Your own rows and those of the people below you (optionally one person); never of anyone above you
    const onlyMine = !isActivitiesManager(user) || q.mine === 'true';
    const visible = onlyMine ? [user.id] : await visibleWorkUserIds(this.prisma, tenantId, user);
    if (!onlyMine && q.userId && visible && !visible.includes(q.userId)) {
      throw new ForbiddenException('You can only see your own work and the work of people below you.');
    }
    const userId = onlyMine ? user.id : q.userId || (visible ? { in: visible } : undefined);

    const entries = await this.prisma.dailyWorkEntry.findMany({
      where: {
        tenantId,
        workDate: { gte: from, lte: to },
        ...(q.projectId ? { projectId: q.projectId } : {}),
        ...(userId ? { userId } : {}),
      },
      orderBy: [{ workDate: 'desc' }, { createdAt: 'asc' }],
      take: 3000,
      include: {
        user: { select: userSelect },
        project: { select: { id: true, name: true } },
      },
    });

    return { today, from, to, entries };
  }

  /** projectId null = general work in the person's own folder (no project). */
  async createEntry(user: ScopedUser, projectId: string | null, dto: WorkEntryInput) {
    const tenantId = requireTenantId(user);
    if (projectId) {
      const project = await this.findProjectOrFail(projectId, user);
      if (!isActivitiesManager(user)) await this.requireProjectMember(user, project);
      if (['completed', 'cancelled'].includes(project.status) || project.archivedAt) {
        throw new BadRequestException(`This project is ${project.archivedAt ? 'archived' : project.status}. Entries can no longer be added.`);
      }
    }

    if (dto.requestId && !(projectId && (await this.prisma.supportRequest.count({ where: { id: dto.requestId, projectId } })))) {
      throw new BadRequestException('This support request is not in the project.');
    }

    const today = indiaToday();
    const clean = this.cleanEntry(dto, true);
    await this.checkDailyHours(user.id, tenantId, today, clean.hours!, undefined);

    const entry = await this.prisma.dailyWorkEntry.create({
      data: {
        tenantId,
        projectId,
        userId: user.id, // always the signed-in person: nobody can enter work for someone else
        workDate: today, // always today in India time: past days cannot be entered
        workDone: clean.workDone!,
        hours: clean.hours!,
        status: clean.status || 'done',
        remarks: clean.remarks,
        chargeable: clean.chargeable,
        requestId: dto.requestId || null,
      },
      include: { user: { select: userSelect }, project: { select: { id: true, name: true } } },
    });
    this.logger.log(`Work entry added: project ${projectId || 'none'}, user ${user.employeeCode}, ${today}`);
    return entry;
  }

  async updateEntry(user: ScopedUser, entryId: string, dto: WorkEntryInput) {
    const entry = await this.findOwnTodayEntry(user, entryId);
    const clean = this.cleanEntry(dto, false);
    if (clean.hours !== undefined) {
      await this.checkDailyHours(user.id, entry.tenantId, entry.workDate, clean.hours, entry.id);
    }
    return this.prisma.dailyWorkEntry.update({
      where: { id: entry.id },
      data: clean,
      include: { user: { select: userSelect }, project: { select: { id: true, name: true } } },
    });
  }

  async deleteEntry(user: ScopedUser, entryId: string) {
    const entry = await this.findOwnTodayEntry(user, entryId);
    await this.prisma.dailyWorkEntry.delete({ where: { id: entry.id } });
    return { success: true };
  }

  // ─── Earlier Excel uploads (read-only) ────────────────────────────────────────

  async listLogs(user: ScopedUser, projectId: string) {
    const project = await this.findProjectOrFail(projectId, user);
    if (!isActivitiesManager(user)) await this.requireProjectMember(user, project);
    const visible = await visibleWorkUserIds(this.prisma, project.tenantId, user);

    return this.prisma.projectDailyLog.findMany({
      where: { projectId, ...(visible ? { uploadedById: { in: visible } } : {}) },
      orderBy: { logDate: 'desc' },
      include: { uploadedBy: { select: userSelect } },
    });
  }

  async deleteLog(user: ScopedUser, projectId: string, logId: string) {
    this.requireRole(user, PROJECT_DELETE_ROLES, 'Only Administrators can delete earlier uploads.');
    await this.findProjectOrFail(projectId, user);
    const res = await this.prisma.projectDailyLog.deleteMany({ where: { id: logId, projectId } });
    if (res.count === 0) throw new NotFoundException('Upload not found.');
    return { success: true };
  }

  // ─── Helpers ──────────────────────────────────────────────────────────────────

  private cleanEntry(dto: WorkEntryInput, isCreate: boolean): WorkEntryInput {
    const out: WorkEntryInput = {};

    if (isCreate || dto.workDone !== undefined) {
      const workDone = sanitizeHtml(String(dto.workDone ?? '')).trim();
      if (!workDone) throw new BadRequestException('Please enter the work done.');
      if (workDone.length > 2000) throw new BadRequestException('Work done is too long (max 2000 characters).');
      out.workDone = workDone;
    }

    if (isCreate || dto.hours !== undefined) {
      const hours = Number(dto.hours);
      if (!Number.isFinite(hours) || hours <= 0) throw new BadRequestException('Please enter the hours spent (more than 0).');
      if (hours > MAX_HOURS_PER_DAY) throw new BadRequestException(`Hours cannot be more than ${MAX_HOURS_PER_DAY}.`);
      out.hours = Math.round(hours * 100) / 100;
    }

    if (dto.status !== undefined) {
      if (!(ENTRY_STATUSES as readonly string[]).includes(dto.status)) {
        throw new BadRequestException('Status must be Done, In progress or Blocked.');
      }
      out.status = dto.status;
    }

    if (dto.remarks !== undefined) {
      const remarks = sanitizeHtml(String(dto.remarks ?? '')).trim();
      if (remarks.length > 1000) throw new BadRequestException('Remarks are too long (max 1000 characters).');
      out.remarks = remarks || null;
    }

    if (dto.chargeable !== undefined) out.chargeable = dto.chargeable;

    return out;
  }

  /** A person's total hours for one day, across all projects, must stay within 24. */
  private async checkDailyHours(userId: string, tenantId: string, day: string, hours: number, excludeId?: string) {
    const agg = await this.prisma.dailyWorkEntry.aggregate({
      _sum: { hours: true },
      where: { userId, tenantId, workDate: day, ...(excludeId ? { id: { not: excludeId } } : {}) },
    });
    const total = (agg._sum.hours || 0) + hours;
    if (total > MAX_HOURS_PER_DAY) {
      throw new BadRequestException(
        `Your hours for today would be ${Math.round(total * 100) / 100}. The total for one day cannot be more than ${MAX_HOURS_PER_DAY}.`,
      );
    }
  }

  /** The row must belong to the signed-in person and be dated today (India time). */
  private async findOwnTodayEntry(user: ScopedUser, entryId: string) {
    const tenantId = requireTenantId(user);
    const entry = await this.prisma.dailyWorkEntry.findFirst({ where: { id: entryId, tenantId } });
    if (!entry) throw new NotFoundException('Entry not found.');
    if (entry.userId !== user.id) {
      throw new ForbiddenException('You can only change your own entries.');
    }
    if (entry.workDate !== indiaToday()) {
      throw new ForbiddenException('Entries from earlier days are locked and cannot be changed.');
    }
    return entry;
  }

  private async requireProjectMember(user: ScopedUser, project: { id: string; createdById: string | null; managerId?: string | null }) {
    if (project.createdById === user.id || project.managerId === user.id) return;
    const assignment = await this.prisma.projectAssignment.findFirst({
      where: { projectId: project.id, userId: user.id },
      select: { id: true },
    });
    if (!assignment) throw new ForbiddenException('You are not assigned to this project.');
  }

  private requireRole(user: ScopedUser, allowed: string[], message: string) {
    if (!allowed.includes(roleOf(user))) throw new ForbiddenException(message);
  }

  private async findProjectOrFail(id: string, user?: ScopedUser) {
    const tenantId = requireTenantId(user);
    const project = await this.prisma.project.findFirst({ where: { id, tenantId } });
    if (!project) throw new NotFoundException('Project not found.');
    return project;
  }
}
