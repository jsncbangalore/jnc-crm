import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { WhatsAppService } from '../whatsapp/whatsapp.service';
import { fillTemplate, waNumber } from '../whatsapp/whatsapp.util';
import { AuditService } from '../audit/audit.service';
import { ScopedUser } from '../auth/scoping.service';
import { requireTenantId } from '../common/tenant.util';
import { FlowEngineService } from './flow-engine.service';
import { SaveFlowDto, TestMessageDto, TryFlowDto } from './flows.dto';
import { Details, Step, checkPasses, cleanSteps, cleanTrigger, everyStep, fill, letter, plan } from './flow-steps';

const NEEDS_MAIL = 'Connect your company email first (Settings, Mail accounts). Flows send from your own address.';
const NEEDS_WHATSAPP = 'Connect WhatsApp first (Settings, Leads and email, WhatsApp). The flow sends from your own number.';
const SAMPLE: Details = { name: 'Ravi Kumar', company: 'Kumar Traders', product: 'CCTV camera', quantity: '4 Nos', lead_number: 'LD/26-27/0001', assigned: 'Priya' };

@Injectable()
export class FlowsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: NotificationsService,
    private readonly audit: AuditService,
    private readonly engine: FlowEngineService,
    private readonly whatsapp: WhatsAppService,
  ) {}

  private async mailReady(tenantId: string) {
    return (await this.prisma.mailAccount.count({ where: { tenantId, isActive: true } })) > 0;
  }

  private async find(id: string, tenantId: string) {
    const flow = await this.prisma.leadFlow.findFirst({ where: { id, tenantId, deletedAt: null } });
    if (!flow) throw new NotFoundException('This flow was not found. It may have been deleted.');
    return flow;
  }

  private log(user: ScopedUser, tenantId: string, action: string, flow: { id: string; name: string }, more: object = {}) {
    return this.audit.log({ tenantId, actorId: user.id, actorName: user.employeeCode, action, entityName: 'LeadFlow', entityId: flow.id, afterState: { name: flow.name, ...more } });
  }

  async list(user: ScopedUser) {
    const tenantId = requireTenantId(user);
    const week = new Date(Date.now() - 7 * 86_400_000);
    const [flows, runs, failed, mailReady, whatsappReady, people] = await Promise.all([
      this.prisma.leadFlow.findMany({ where: { tenantId, deletedAt: null }, orderBy: [{ isOn: 'desc' }, { updatedAt: 'desc' }] }),
      this.prisma.leadFlowRun.groupBy({ by: ['flowId', 'state'], where: { tenantId }, _count: { _all: true } }),
      this.prisma.leadFlowLog.findMany({ where: { tenantId, result: 'failed', createdAt: { gt: week } }, select: { run: { select: { flowId: true } } }, take: 2000 }),
      this.mailReady(tenantId),
      this.whatsapp.ready(tenantId),
      this.prisma.user.findMany({ where: { tenantId, isActive: true, deletedAt: null }, select: { id: true, name: true, role: true }, orderBy: { name: 'asc' } }),
    ]);
    const count = (flowId: string, state: string) => runs.find((r) => r.flowId === flowId && r.state === state)?._count._all || 0;
    return {
      mailReady,
      whatsappReady,
      people,
      flows: flows.map((f) => ({
        id: f.id, name: f.name, isOn: f.isOn, trigger: { event: f.event, sources: f.sources, status: f.status }, steps: f.steps, stopWhenClosed: f.stopWhenClosed, updatedAt: f.updatedAt,
        counts: { running: count(f.id, 'running'), done: count(f.id, 'done'), stopped: count(f.id, 'stopped'), failed: failed.filter((x) => x.run.flowId === f.id).length },
      })),
    };
  }

  /** The last leads that went through a flow, with what happened at each step */
  async runs(id: string, user: ScopedUser) {
    const tenantId = requireTenantId(user);
    await this.find(id, tenantId);
    return this.prisma.leadFlowRun.findMany({
      where: { flowId: id, tenantId }, orderBy: { startedAt: 'desc' }, take: 50,
      select: {
        id: true, state: true, reason: true, startedAt: true, finishedAt: true, nextAt: true,
        lead: { select: { id: true, leadNumber: true, customerName: true } },
        logs: { select: { type: true, result: true, detail: true, createdAt: true }, orderBy: { createdAt: 'asc' } },
      },
    });
  }

  /** What all flows did, newest first; `problems` = only the steps that failed */
  async history(user: ScopedUser, problems: boolean, page: number) {
    const tenantId = requireTenantId(user);
    const where = { tenantId, ...(problems ? { result: 'failed' } : {}) };
    const [total, items] = await Promise.all([
      this.prisma.leadFlowLog.count({ where }),
      this.prisma.leadFlowLog.findMany({
        where, orderBy: { createdAt: 'desc' }, skip: (page - 1) * 25, take: 25,
        select: { id: true, type: true, result: true, detail: true, createdAt: true, run: { select: { flow: { select: { name: true } }, lead: { select: { id: true, leadNumber: true, customerName: true } } } } },
      }),
    ]);
    return { total, page, pages: Math.max(1, Math.ceil(total / 25)), items };
  }

  private async read(dto: SaveFlowDto, tenantId: string) {
    const trigger = cleanTrigger(dto.trigger);
    const steps = cleanSteps(dto.steps);
    const people = [...new Set(everyStep(steps).flatMap((s) => (s.type === 'assign' && s.userId ? [s.userId] : [])))];
    if (people.length && (await this.prisma.user.count({ where: { id: { in: people }, tenantId, isActive: true, deletedAt: null } })) < people.length) {
      throw new BadRequestException('Choose an active person for the "Assign" step.');
    }
    return { name: dto.name.trim(), ...trigger, steps: steps as any, stopWhenClosed: dto.stopWhenClosed ?? true };
  }

  private async mayRun(steps: Step[], tenantId: string) {
    if (!steps.length) throw new BadRequestException('Add at least one step first.');
    if (everyStep(steps).some((s) => s.type === 'email') && !(await this.mailReady(tenantId))) throw new BadRequestException(NEEDS_MAIL);
    if (everyStep(steps).some((s) => s.type === 'whatsapp_send') && !(await this.whatsapp.ready(tenantId))) throw new BadRequestException(NEEDS_WHATSAPP);
  }

  async create(dto: SaveFlowDto, user: ScopedUser) {
    const tenantId = requireTenantId(user);
    if ((await this.prisma.leadFlow.count({ where: { tenantId, deletedAt: null } })) >= 50) throw new BadRequestException('A company can have at most 50 flows. Delete one first.');
    const flow = await this.prisma.leadFlow.create({ data: { tenantId, createdById: user.id, ...(await this.read(dto, tenantId)) } });
    await this.log(user, tenantId, 'CREATE', flow);
    return { id: flow.id };
  }

  /** Leads already in the flow finish with the old steps; new leads get the new ones */
  async update(id: string, dto: SaveFlowDto, user: ScopedUser) {
    const tenantId = requireTenantId(user);
    const old = await this.find(id, tenantId);
    const data = await this.read(dto, tenantId);
    if (old.isOn) await this.mayRun(data.steps as Step[], tenantId);
    const flow = await this.prisma.leadFlow.update({ where: { id }, data });
    await this.log(user, tenantId, 'UPDATE', flow);
    return { id };
  }

  async setOn(id: string, on: boolean, user: ScopedUser) {
    const tenantId = requireTenantId(user);
    const flow = await this.find(id, tenantId);
    if (on) await this.mayRun(flow.steps as unknown as Step[], tenantId);
    await this.prisma.leadFlow.update({ where: { id }, data: { isOn: on, ...(on ? { turnedOnAt: new Date() } : {}) } });
    const stopped = on
      ? 0
      : (await this.prisma.leadFlowRun.updateMany({ where: { flowId: id, state: 'running' }, data: { state: 'stopped', reason: 'The flow was turned off', finishedAt: new Date(), claimedAt: null } })).count;
    await this.log(user, tenantId, on ? 'FLOW_ON' : 'FLOW_OFF', flow, { stopped });
    return { on, stopped };
  }

  async remove(id: string, user: ScopedUser) {
    const tenantId = requireTenantId(user);
    const flow = await this.find(id, tenantId);
    if (flow.isOn) await this.setOn(id, false, user);
    await this.prisma.leadFlow.update({ where: { id }, data: { deletedAt: new Date() } });
    await this.log(user, tenantId, 'DELETE', flow);
    return { ok: true };
  }

  /** Shows what would happen, step by step. Sends and changes nothing. */
  async tryOut(dto: TryFlowDto, user: ScopedUser) {
    const tenantId = requireTenantId(user);
    const steps = cleanSteps(dto.steps);
    const lead = dto.leadId
      ? await this.prisma.lead.findFirst({ where: { id: dto.leadId, tenantId, deletedAt: null }, include: { company: { select: { name: true } }, assignedTo: { select: { name: true } } } })
      : null;
    if (dto.leadId && !lead) throw new NotFoundException('This lead was not found.');
    const mine = await this.mail.getBranding(tenantId);
    const details: Details = lead ? await this.engine.detailsOf(lead) : { ...SAMPLE, my_company: mine.companyDisplayName, my_phone: mine.companyPhone };
    const facts = {
      status: lead?.status || 'new', source: lead?.source || 'web', customerEmail: lead ? lead.customerEmail : 'ravi', estimatedValue: lead ? lead.estimatedValue : 50000,
      contacted: Boolean(lead && lead.status !== 'new'),
    };
    const names = new Map((await this.prisma.user.findMany({ where: { tenantId }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
    const ops = plan(steps);
    const out: { id: string; type: string; title: string; text: string }[] = [];
    for (let at = 0; at < ops.length; ) {
      const op = ops[at];
      if (op.op === 'jump') {
        at = op.to;
        continue;
      }
      if (op.op === 'check') {
        const yes = checkPasses(op.step, facts);
        out.push({ id: op.step.id, type: 'check', title: yes ? 'Yes' : 'No', text: '' });
        at = yes ? at + 1 : op.no;
        continue;
      }
      const s = op.step;
      at++;
      const add = (title: string, text = '') => out.push({ id: s.id, type: s.type, title, text });
      if (s.type === 'stop') {
        add('Stop');
        break;
      }
      if (s.type === 'email') {
        if (facts.customerEmail) add(fill(s.subject, details), fill(s.body, details));
        else add('Not sent: the lead has no email address');
      } else if (s.type === 'whatsapp') add(`Task: send WhatsApp to ${details.name}`, fill(s.message, details));
      else if (s.type === 'whatsapp_send') {
        if (lead && !waNumber(lead.customerPhone)) add('Not sent: the lead has no mobile number');
        else add(`WhatsApp to ${details.name}`, fillTemplate(s, s.values.map((v) => fill(v, details))));
      } else if (s.type === 'task') add(fill(s.title, details), fill(s.note, details));
      else if (s.type === 'wait') add(`${s.amount} ${s.amount === 1 ? s.unit.slice(0, -1) : s.unit}`);
      else if (s.type === 'assign') add(s.userId ? names.get(s.userId) || 'Person not found' : 'Sales person with the fewest open leads');
      else if (s.type === 'status') {
        facts.status = s.status;
        add(s.status);
      }
    }
    return { lead: lead ? `${lead.leadNumber}, ${lead.customerName}` : 'an example customer', steps: out };
  }

  /** One email to the person who is signed in, never to a customer */
  async testEmail(dto: TestMessageDto, user: ScopedUser) {
    const tenantId = requireTenantId(user);
    if (!(await this.mailReady(tenantId))) throw new BadRequestException(NEEDS_MAIL);
    const me = await this.prisma.user.findUnique({ where: { id: user.id }, select: { email: true } });
    if (!me?.email) throw new BadRequestException('Your account has no email address.');
    const [step] = cleanSteps([{ type: 'email', subject: dto.subject, body: dto.body }]) as Extract<Step, { type: 'email' }>[];
    const mine = await this.mail.getBranding(tenantId);
    const details = { ...SAMPLE, my_company: mine.companyDisplayName, my_phone: mine.companyPhone };
    const body = fill(step.body, details);
    const res = await this.mail.sendEmail({
      tenantId, to: me.email, subject: `Test: ${fill(step.subject, details)}`, html: letter(body, mine.companyDisplayName, mine.companyPhone), text: body,
      senderType: 'sales', purpose: 'lead_flow_test', throwOnError: false,
    });
    if (!res.success) throw new BadRequestException(res.error || 'The test email was not sent.');
    return { to: me.email };
  }
}
