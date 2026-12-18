import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { requireTenantId } from '../common/tenant.util';
import { parseDeviceLabel } from '../common/device.util';
import { FeedbackListDto, SendFeedbackDto } from './feedback.dto';
import { AutomationsService } from '../platform-automations/automations.service';
import { RulesService } from '../platform-automations/rules.service';

const PER_PAGE = 25;
const company = { select: { id: true, name: true, code: true } } as const;

@Injectable()
export class FeedbackService {
  constructor(private readonly prisma: PrismaService, private readonly automations: AutomationsService, private readonly rules: RulesService) {}

  // ─── The person who wrote it ──────────────────────────────────────────────

  /** Only their own. A company admin gets no more than anyone else: people must be able to write freely. */
  private async own(id: string, user: any) {
    const f = await this.prisma.feedback.findFirst({ where: { id, userId: user.id, tenantId: requireTenantId(user) }, include: { messages: { where: { internal: false }, orderBy: { createdAt: 'asc' } } } });
    if (!f) throw new NotFoundException('This feedback was not found.');
    return f;
  }

  /** Someone of the platform team inside a company must not write in the name of that person */
  private mustBeThemself(user: any) {
    if (user.impersonatorAdminId) throw new ForbiddenException('You are inside a company as its administrator. Leave the company first.');
  }

  private messages(list: { id: string; fromPlatform: boolean; authorName: string; text: string; createdAt: Date }[]) {
    return list.map((m) => ({ id: m.id, fromPlatform: m.fromPlatform, authorName: m.authorName, text: m.text, createdAt: m.createdAt }));
  }

  async send(dto: SendFeedbackDto, user: any, userAgent?: string) {
    this.mustBeThemself(user);
    const f = await this.prisma.feedback.create({
      data: {
        tenantId: requireTenantId(user),
        userId: user.id,
        userName: user.name || 'User',
        userEmail: user.email || null,
        userRole: user.role,
        kind: dto.kind,
        text: dto.text,
        page: dto.page?.split(/[?#]/)[0] || null,
        device: parseDeviceLabel(userAgent) || null,
        photo: dto.photo || null,
      },
      include: { tenant: { select: { name: true, code: true } } },
    });
    void this.automations.feedbackArrived(f); // never waits for, or fails on, email
    void this.rules.feedbackArrived(f);
    return { id: f.id };
  }

  async mine(user: any) {
    const rows = await this.prisma.feedback.findMany({
      where: { userId: user.id, tenantId: requireTenantId(user) },
      orderBy: { lastAt: 'desc' },
      take: 100,
      select: {
        id: true, kind: true, text: true, status: true, userUnread: true, createdAt: true, lastAt: true,
        messages: { where: { internal: false }, orderBy: { createdAt: 'desc' }, take: 1, select: { text: true, fromPlatform: true, createdAt: true } },
      },
    });
    // the newest message is the preview of the chat, as in a phone's chat list
    return { items: rows.map(({ messages, ...r }) => ({ ...r, last: messages[0] ? { text: messages[0].text.slice(0, 120), fromPlatform: messages[0].fromPlatform, at: messages[0].createdAt } : { text: r.text.slice(0, 120), fromPlatform: false, at: r.createdAt } })) };
  }

  async unread(user: any) {
    return { count: user.tenantId ? await this.prisma.feedback.count({ where: { userId: user.id, tenantId: user.tenantId, userUnread: true } }) : 0 };
  }

  async open(id: string, user: any) {
    const f = await this.own(id, user);
    // the person has seen everything up to now (not when the CRM team looks from inside the company)
    if (!user.impersonatorAdminId) await this.prisma.feedback.update({ where: { id }, data: { userUnread: false, userReadAt: new Date() } });
    return { id: f.id, kind: f.kind, text: f.text, page: f.page, photo: f.photo, status: f.status, createdAt: f.createdAt, teamReadAt: f.teamReadAt, messages: this.messages(f.messages) };
  }

  /** An answer to something solved opens it again */
  async answer(id: string, text: string, user: any) {
    this.mustBeThemself(user);
    const f = await this.own(id, user);
    await this.prisma.$transaction([
      this.prisma.feedbackMessage.create({ data: { feedbackId: id, fromPlatform: false, authorId: user.id, authorName: user.name || 'User', text } }),
      this.prisma.feedback.update({ where: { id }, data: { lastAt: new Date(), userUnread: false, status: f.status === 'solved' ? 'new' : f.status } }),
    ]);
    return { success: true };
  }

  // ─── The platform team ────────────────────────────────────────────────────

  async list(q: FeedbackListDto) {
    const page = Math.max(1, Number(q.page) || 1);
    const search = q.search?.trim();
    const like = { contains: search, mode: 'insensitive' as const };
    const base: Prisma.FeedbackWhereInput = {
      ...(q.kind ? { kind: q.kind } : {}),
      ...(q.tenantId ? { tenantId: q.tenantId } : {}),
      ...(search ? { OR: [{ text: like }, { userName: like }, { userEmail: like }, { tenant: { name: like } }, { tenant: { code: like } }, { messages: { some: { text: like } } }] } : {}),
    };
    const where = { ...base, ...(q.status ? { status: q.status } : {}) };
    const [rows, total, groups] = await Promise.all([
      this.prisma.feedback.findMany({
        where,
        orderBy: { lastAt: 'desc' },
        skip: (page - 1) * PER_PAGE,
        take: PER_PAGE,
        select: {
          id: true, kind: true, text: true, page: true, status: true, userName: true, userRole: true, createdAt: true, lastAt: true, tenant: company,
          teamReadAt: true,
          messages: { where: { internal: false }, orderBy: { createdAt: 'desc' }, take: 30, select: { text: true, fromPlatform: true, createdAt: true } },
        },
      }),
      this.prisma.feedback.count({ where }),
      this.prisma.feedback.groupBy({ by: ['status'], where: base, _count: true }),
    ]);
    const counts = Object.fromEntries(groups.map((g) => [g.status, g._count]));
    return {
      items: rows.map(({ messages, teamReadAt, ...r }) => {
        const seen = teamReadAt?.getTime() || 0;
        // the person's messages the team has not opened yet (the first message counts too)
        const unread = messages.filter((m) => !m.fromPlatform && m.createdAt.getTime() > seen).length + (r.createdAt.getTime() > seen && !messages.some((m) => m.fromPlatform) ? 1 : 0);
        const last = messages[0] ? { text: messages[0].text.slice(0, 120), fromPlatform: messages[0].fromPlatform, at: messages[0].createdAt } : { text: r.text.slice(0, 120), fromPlatform: false, at: r.createdAt };
        return { ...r, last, unread, waitsForUs: r.status !== 'solved' && !messages[0]?.fromPlatform };
      }),
      total,
      pages: Math.max(1, Math.ceil(total / PER_PAGE)),
      counts: { new: counts.new || 0, working: counts.working || 0, solved: counts.solved || 0 },
    };
  }

  async newCount() {
    return { count: await this.prisma.feedback.count({ where: { status: 'new' } }) };
  }

  /** The platform team opens a chat: everything the person wrote up to now counts as read */
  async read(id: string, seen = true) {
    if (seen) await this.prisma.feedback.updateMany({ where: { id }, data: { teamReadAt: new Date() } });
    const f = await this.prisma.feedback.findUnique({ where: { id }, include: { tenant: company, messages: { orderBy: { createdAt: 'asc' } } } });
    if (!f) throw new NotFoundException('This feedback was not found.');
    return { ...f, messages: f.messages.map((m) => ({ ...this.messages([m])[0], internal: m.internal })) };
  }

  async write(id: string, text: string, internal: boolean, user: any) {
    const f = await this.read(id);
    const save = this.prisma.feedbackMessage.create({ data: { feedbackId: id, fromPlatform: true, internal, authorId: user.id, authorName: user.name || 'Support', text } });
    // A note changes nothing for the person. An answer to something new means somebody works on it.
    if (internal) await save;
    else await this.prisma.$transaction([save, this.prisma.feedback.update({ where: { id }, data: { lastAt: new Date(), userUnread: true, status: f.status === 'new' ? 'working' : f.status } })]);
    return this.read(id);
  }

  async setStatus(id: string, status: string) {
    const f = await this.read(id);
    // The person sees a dot when it is solved, not for the steps in between
    if (f.status !== status) await this.prisma.feedback.update({ where: { id }, data: { status, ...(status === 'solved' ? { userUnread: true } : {}) } });
    return this.read(id);
  }
}
