import { leadMove, moveTitle, stageName } from '../leads/lead-stage.util';
import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { fillTemplate } from '../whatsapp/whatsapp.util';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { WhatsAppService } from '../whatsapp/whatsapp.service';
import { isTrialExpired } from '../common/tenant-provisioning';
import { Details, Op, Step, checkPasses, fill, letter, plan, sourceOf, waitMinutes, whatsappLink } from './flow-steps';

const EVERY = 30_000;
const CLAIM_MS = 10 * 60_000; // a server that stopped half-way: another one goes on after this
const EMAILS_PER_DAY = 300; // for one company, from all its flows
const SALES = ['sales_representative', 'employee', 'sales'];

type Result = { result: 'done' | 'skipped' | 'failed'; detail: string };
const leadWith = {
  company: { select: { name: true } },
  assignedTo: { select: { name: true } },
  tenant: { select: { status: true, deletedAt: true, trialEndsAt: true } },
} as const;

/**
 * Walks leads through the flows that are on.
 * Each step is marked as taken BEFORE it is done, so if a server stops half-way a customer can miss one message
 * but never gets it twice.
 */
@Injectable()
export class FlowEngineService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(FlowEngineService.name);
  private timer?: NodeJS.Timeout;
  private busy = false;
  private again = false;
  now = () => new Date(); // one clock for everything here; the tests move it

  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: NotificationsService,
    private readonly whatsapp: WhatsAppService,
  ) {}

  onModuleInit() {
    this.timer = setInterval(() => void this.tick(), EVERY);
    this.timer.unref?.();
  }
  onModuleDestroy() {
    clearInterval(this.timer);
  }

  // ─── A lead comes in ─────────────────────────────────────────────────────

  /** Called for each new lead; not for leads from an Excel import. Never stops the lead from being saved. */
  async leadCreated(lead: { id: string; tenantId: string; source: string }) {
    try {
      const flows = await this.prisma.leadFlow.findMany({ where: { tenantId: lead.tenantId, isOn: true, deletedAt: null, event: 'new_lead' } });
      await this.start(flows.filter((f) => !f.sources.length || f.sources.includes(sourceOf(lead.source))), lead.id);
    } catch (e: any) {
      this.logger.error(`Flows for a new lead failed: ${e?.message}`);
    }
  }

  /** The lead moved to another stage. Waits a moment, because the change may still be inside a transaction. */
  async stageChanged(leadId: string, status: string, waitMs = 2000) {
    try {
      await new Promise((r) => setTimeout(r, waitMs));
      const lead = await this.prisma.lead.findFirst({ where: { id: leadId, status, deletedAt: null }, select: { tenantId: true } });
      if (!lead) return;
      await this.start(await this.prisma.leadFlow.findMany({ where: { tenantId: lead.tenantId, isOn: true, deletedAt: null, event: 'status_change', status } }), leadId);
    } catch (e: any) {
      this.logger.error(`Flows for a changed lead failed: ${e?.message}`);
    }
  }

  private async start(flows: { id: string; tenantId: string; steps: any }[], leadId: string) {
    if (!flows.length) return;
    const lead = await this.prisma.lead.findUnique({ where: { id: leadId }, select: { customerPhone: true, customerEmail: true } });
    const same = [lead?.customerPhone && { customerPhone: lead.customerPhone }, lead?.customerEmail && { customerEmail: lead.customerEmail }].filter(Boolean) as object[];
    for (const f of flows) {
      // The same customer asking again while the first enquiry is still in this flow: one set of messages is enough
      const already = same.length && (await this.prisma.leadFlowRun.count({ where: { flowId: f.id, state: 'running', lead: { OR: same } } }));
      if (already) continue;
      // Once for each lead and flow: the database refuses a second one
      await this.prisma.leadFlowRun.createMany({ data: [{ tenantId: f.tenantId, flowId: f.id, leadId, steps: f.steps, nextAt: this.now() }], skipDuplicates: true });
    }
    void this.tick();
  }

  // ─── The steps ───────────────────────────────────────────────────────────

  async tick() {
    if (this.busy) {
      this.again = true;
      return;
    }
    this.busy = true;
    try {
      do {
        this.again = false;
        for (;;) {
          const due = await this.prisma.leadFlowRun.findMany({
            where: { state: 'running', nextAt: { lte: this.now() }, OR: [{ claimedAt: null }, { claimedAt: { lt: new Date(this.now().getTime() - CLAIM_MS) } }] },
            orderBy: { nextAt: 'asc' }, take: 50, select: { id: true, claimedAt: true },
          });
          if (!due.length) break;
          for (const { id, claimedAt } of due) {
            const { count } = await this.prisma.leadFlowRun.updateMany({ where: { id, claimedAt, state: 'running' }, data: { claimedAt: this.now() } });
            if (!count) continue; // another server took it
            await this.walk(id).catch(async (e) => {
              this.logger.error(`Flow run ${id}: ${e?.message}`);
              await this.prisma.leadFlowRun.updateMany({ where: { id, state: 'running' }, data: { claimedAt: null, nextAt: new Date(this.now().getTime() + CLAIM_MS) } });
            });
          }
        }
      } while (this.again);
    } catch (e: any) {
      this.logger.error(`Flows: ${e?.message}`);
    } finally {
      this.busy = false;
    }
  }

  private async walk(id: string) {
    for (;;) {
      const run = await this.prisma.leadFlowRun.findUnique({ where: { id }, include: { flow: true, lead: { include: leadWith } } });
      if (!run || run.state !== 'running') return;
      const { flow, lead } = run;
      const end = (state: 'done' | 'stopped', reason = '') =>
        this.prisma.leadFlowRun.updateMany({ where: { id, state: 'running' }, data: { state, reason: reason || null, finishedAt: this.now(), claimedAt: null } });

      if (!flow.isOn || flow.deletedAt) return void (await end('stopped', 'The flow was turned off'));
      if (lead.deletedAt) return void (await end('stopped', 'The lead was deleted'));
      if (lead.tenant.status !== 'active' || lead.tenant.deletedAt || isTrialExpired(lead.tenant as any)) return void (await end('stopped', 'The company account is not active'));
      if (flow.stopWhenClosed && ['won', 'lost'].includes(lead.status) && flow.status !== lead.status) return void (await end('stopped', `The lead is ${lead.status}`));

      const ops = plan(run.steps as unknown as Step[]);
      const op: Op | undefined = ops[run.at];
      if (!op) return void (await end('done'));
      const take = async (next: number, more: object = {}) =>
        (await this.prisma.leadFlowRun.updateMany({ where: { id, at: run.at, state: 'running' }, data: { at: next, ...more } })).count > 0;

      if (op.op === 'jump') {
        if (!(await take(op.to))) return;
        continue;
      }
      const note = (result: string, detail: string) =>
        this.prisma.leadFlowLog.create({ data: { tenantId: run.tenantId, runId: id, stepId: op.step.id, type: op.step.type, result, detail: detail.slice(0, 500) } });

      if (op.op === 'check') {
        const contacted = lead.status !== 'new' || (await this.prisma.leadActivity.count({ where: { leadId: lead.id, type: { in: ['call', 'email', 'meeting', 'note', 'whatsapp'] }, userId: { not: null } } })) > 0;
        const answered = op.step.check === 'wa_answered' && (await this.prisma.whatsAppMessage.count({ where: { tenantId: run.tenantId, leadId: lead.id, direction: 'in', createdAt: { gt: run.startedAt } } })) > 0;
        const yes = checkPasses(op.step, { ...lead, contacted, answered });
        if (!(await take(yes ? run.at + 1 : op.no))) return;
        await note('done', yes ? 'Yes' : 'No');
        continue;
      }

      const step = op.step;
      if (step.type === 'stop') {
        await note('done', '');
        return void (await end('done'));
      }
      if (step.type === 'wait') {
        const until = new Date(this.now().getTime() + waitMinutes(step) * 60_000);
        if (await take(run.at + 1, { nextAt: until, claimedAt: null })) await note('done', until.toISOString());
        return;
      }
      if (step.type === 'email') {
        const sent = await this.prisma.leadFlowLog.count({ where: { tenantId: run.tenantId, type: 'email', result: 'done', createdAt: { gt: new Date(this.now().getTime() - 86_400_000) } } });
        if (sent >= EMAILS_PER_DAY) {
          await this.prisma.leadFlowRun.updateMany({ where: { id }, data: { claimedAt: null, nextAt: new Date(this.now().getTime() + 3_600_000) } });
          return;
        }
      }

      if (step.type === 'whatsapp_send' && !(await this.whatsapp.hasRoom(run.tenantId))) {
        await this.prisma.leadFlowRun.updateMany({ where: { id }, data: { claimedAt: null, nextAt: new Date(this.now().getTime() + 3_600_000) } });
        return;
      }

      if (!(await take(run.at + 1))) return;
      const log = await note('doing', '');
      const res = await this.act(step, flow.name, lead).catch((e): Result => ({ result: 'failed', detail: e?.message || 'It did not work' }));
      await this.prisma.leadFlowLog.update({ where: { id: log.id }, data: { result: res.result, detail: res.detail.slice(0, 500) } });
    }
  }

  /** The customer's details for the messages. `lead` comes with its company and the person it is assigned to. */
  async detailsOf(lead: any): Promise<Details> {
    const mine = await this.mail.getBranding(lead.tenantId);
    return {
      name: lead.customerName,
      company: lead.company?.name || lead.customerName,
      product: lead.productName || lead.productCategory,
      quantity: lead.quantity ? `${lead.quantity}${lead.unit ? ` ${lead.unit}` : ''}` : '',
      lead_number: lead.leadNumber,
      assigned: lead.assignedTo?.name,
      my_company: mine.companyDisplayName,
      my_phone: mine.companyPhone,
    };
  }

  private async act(step: Step, flowName: string, lead: any): Promise<Result> {
    const details = await this.detailsOf(lead);
    const say = (text: string) => fill(text, details);
    const history = (type: string, title: string, description = '') =>
      this.prisma.leadActivity.create({ data: { leadId: lead.id, type, title: title.slice(0, 250), description, isCompleted: true, completedAt: new Date() } });

    switch (step.type) {
      case 'email': {
        const to = lead.customerEmail?.trim();
        if (!to) return { result: 'skipped', detail: 'The lead has no email address' };
        const subject = say(step.subject);
        const res = await this.mail.sendEmail({
          tenantId: lead.tenantId, to, subject, html: letter(say(step.body), details.my_company || '', details.my_phone || ''), text: say(step.body),
          senderType: 'sales', purpose: 'lead_flow', relatedEntityType: 'lead', relatedEntityId: lead.id, throwOnError: false,
        });
        if (!res.success) return { result: 'failed', detail: res.error || 'The email was not sent' };
        await history('email', `Email sent by the flow "${flowName}": ${subject}`, say(step.body));
        return { result: 'done', detail: subject };
      }
      case 'whatsapp': {
        const message = say(step.message);
        const link = whatsappLink(lead.customerPhone, message);
        if (!link) return { result: 'skipped', detail: 'The lead has no mobile number' };
        await this.task(lead, `Send WhatsApp to ${lead.customerName}`, `${message}\n\n${link}`);
        return { result: 'done', detail: message };
      }
      case 'whatsapp_send': {
        const values = step.values.map(say);
        const text = fillTemplate(step, values);
        const res = await this.whatsapp.sendTemplate({ tenantId: lead.tenantId, leadId: lead.id, phone: lead.customerPhone, template: step, values });
        if (!res.ok) return { result: res.skipped ? 'skipped' : 'failed', detail: res.error || 'The message was not sent' };
        await history('whatsapp', `WhatsApp sent by the flow "${flowName}"`, text);
        return { result: 'done', detail: text };
      }
      case 'task':
        await this.task(lead, say(step.title), say(step.note));
        return { result: 'done', detail: say(step.title) };
      case 'assign': {
        const user = step.userId
          ? await this.prisma.user.findFirst({ where: { id: step.userId, tenantId: lead.tenantId, isActive: true, deletedAt: null }, select: { id: true, name: true } })
          : await this.leastBusy(lead.tenantId);
        if (!user) return { result: 'failed', detail: step.userId ? 'This person is no longer active' : 'There is no active sales person' };
        if (user.id === lead.assignedToId) return { result: 'skipped', detail: `${user.name} already has this lead` };
        await this.prisma.lead.update({ where: { id: lead.id }, data: { assignedToId: user.id, ownerDisplayName: user.name } });
        await this.mail.createInAppTask({ tenantId: lead.tenantId, leadId: lead.id, userId: user.id, title: `Lead assigned to you: ${lead.leadNumber}, ${lead.customerName}`, description: `By the flow "${flowName}"` });
        return { result: 'done', detail: user.name || '' };
      }
      case 'status': {
        if (lead.status === step.status) return { result: 'skipped', detail: `The lead is already ${step.status}` };
        // A flow only helps a lead forward; taking it back is for people, who say why
        if (step.status !== 'lost' && leadMove(lead.status, step.status, { admin: false }).kind !== 'free') return { result: 'skipped', detail: `The lead is ${stageName(lead.status)} and does not go back to ${stageName(step.status)}` };
        if (step.status === 'lost' && lead.status === 'won') return { result: 'skipped', detail: 'The lead is Won' };
        await this.prisma.lead.update({ where: { id: lead.id }, data: { status: step.status } });
        await this.prisma.statusHistory.create({ data: { entityType: 'lead', entityId: lead.id, fromStatus: lead.status, toStatus: step.status, note: `By the flow "${flowName}"` } });
        await history('status_change', moveTitle(lead.status, step.status), `By the flow "${flowName}"`);
        void this.stageChanged(lead.id, step.status);
        return { result: 'done', detail: step.status };
      }
      default:
        return { result: 'skipped', detail: '' };
    }
  }

  private async task(lead: any, title: string, description: string) {
    const res = await this.mail.createInAppTask({ tenantId: lead.tenantId, leadId: lead.id, userId: lead.assignedToId || undefined, title, description });
    if (!res.success) throw new Error('The task could not be made');
  }

  /** The active sales person with the fewest open leads */
  private async leastBusy(tenantId: string) {
    const people = await this.prisma.user.findMany({ where: { tenantId, isActive: true, deletedAt: null, role: { in: SALES } }, select: { id: true, name: true }, orderBy: { employeeCode: 'asc' } });
    if (!people.length) return null;
    const open = await this.prisma.lead.groupBy({
      by: ['assignedToId'], where: { tenantId, deletedAt: null, status: { notIn: ['won', 'lost'] }, assignedToId: { in: people.map((p) => p.id) } }, _count: { _all: true },
    });
    const count = new Map(open.map((o) => [o.assignedToId, o._count._all]));
    return people.reduce((best, p) => ((count.get(p.id) || 0) < (count.get(best.id) || 0) ? p : best));
  }
}
