import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ProjectBillingService } from './project-billing.service';
import { addDays, daysBetween, indianDay, reminderStep } from './project-periods.util';

const EVERY = 3 * 3600000;
const readable = (day: string) => day.split('-').reverse().join('-');

/** Messages on the Notifications page about projects: what ends soon, which invoices to make, what a customer answered. */
@Injectable()
export class ProjectNoticesService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ProjectNoticesService.name);
  private first?: NodeJS.Timeout;
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly billing: ProjectBillingService,
  ) {}

  onModuleInit() {
    this.first = setTimeout(() => void this.sweep(), 60000);
    this.timer = setInterval(() => void this.sweep(), EVERY);
    this.first.unref?.();
    this.timer.unref?.();
  }

  onModuleDestroy() {
    clearTimeout(this.first);
    clearInterval(this.timer);
  }

  /** To the given people. When none of them is there, to the administrators. */
  async send(project: { id: string; tenantId: string }, userIds: (string | null | undefined)[], subject: string, body: string) {
    const live = { tenantId: project.tenantId, isActive: true, deletedAt: null };
    const ids = [...new Set(userIds.filter((x): x is string => Boolean(x)))];
    let people = ids.length ? await this.prisma.user.findMany({ where: { ...live, id: { in: ids } }, select: { email: true, employeeCode: true, name: true } }) : [];
    if (!people.length) {
      people = await this.prisma.user.findMany({ where: { ...live, role: { in: ['administrator', 'tenant_admin', 'admin'] } }, select: { email: true, employeeCode: true, name: true } });
    }
    await this.prisma.messageLog.createMany({
      data: people.map((p) => ({
        tenantId: project.tenantId, channel: 'system_alert', recipient: p.email || p.employeeCode || p.name, subject, body, status: 'sent', relatedEntityType: 'project', relatedEntityId: project.id,
      })),
    });
  }

  /** Each reminder goes out once, also with two servers running: whoever marks the row first sends it. */
  async sweep(tenantId?: string) {
    const scope = tenantId ? { tenantId } : {};
    const today = indianDay();
    try {
      const ending = await this.prisma.projectRenewal.findMany({
        where: { closedAt: null, endDay: { lte: addDays(today, 60) }, project: { ...scope, archivedAt: null } },
        include: { project: { select: { id: true, name: true, tenantId: true, managerId: true } } },
      });
      for (const r of ending) {
        const step = reminderStep(r.endDay, today);
        if (step == null || (r.remindedDays != null && r.remindedDays <= step)) continue;
        const { count } = await this.prisma.projectRenewal.updateMany({ where: { id: r.id, remindedDays: r.remindedDays, endDay: r.endDay }, data: { remindedDays: step } });
        if (!count) continue;
        const left = daysBetween(today, r.endDay);
        const when = left < 0 ? `ended on ${readable(r.endDay)}` : left === 0 ? 'ends today' : `ends in ${left} day${left === 1 ? '' : 's'}`;
        await this.send(r.project, [r.project.managerId], `${r.name} ${when}`, `${r.name} of project ${r.project.name} ${left < 0 ? 'ended' : 'ends'} on ${readable(r.endDay)}. Open the Support tab of the project to renew it.`);
      }

      const due = await this.billing.dueFor(scope);
      const latest = new Map(due.map((d) => [d.charge.id, d])); // sorted by day: the last one wins
      for (const { charge, period } of latest.values()) {
        if (charge.noticedFor === period) continue;
        const { count } = await this.prisma.projectCharge.updateMany({ where: { id: charge.id, noticedFor: charge.noticedFor }, data: { noticedFor: period } });
        if (!count) continue;
        const accountants = await this.prisma.user.findMany({
          where: { tenantId: charge.project.tenantId, isActive: true, deletedAt: null, role: { in: ['accountant', 'finance_specialist'] } }, select: { id: true },
        });
        await this.send(charge.project, [charge.project.managerId, ...accountants.map((a) => a.id)], `Invoice to make: ${charge.title}`,
          `${charge.project.name}${charge.project.customer ? ` (${charge.project.customer.name})` : ''}. Open Projects and choose "To do" to check and make the invoice.`);
      }
    } catch (e: any) {
      this.logger.error(`Project reminders failed: ${e?.message}`);
    }
  }
}
