import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { ScopedUser } from '../auth/scoping.service';
import { ProjectNoticesService } from './project-notices.service';
import { indianDay } from './project-periods.util';
import { ApprovalAnswerDto, CampaignDto, ContentDto, FigureDto, PackageDto } from './project-work.dto';
import { ProjectsService, SEE_ALL, hasRole } from './projects.service';

const TX = { timeout: 30000, maxWait: 10000 };
const fileFields = { select: { id: true, name: true, mimeType: true }, orderBy: { createdAt: 'asc' as const } };
/** The customer can see these on the approval page */
const SHOWN = ['approval', 'approved', 'change'];
const text = (v?: string) => (v === undefined ? undefined : v.trim() || null);
const lower = (s: string) => s.trim().toLowerCase();

@Injectable()
export class ProjectContentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly projects: ProjectsService,
    private readonly notices: ProjectNoticesService,
  ) {}

  private async open(id: string, user: ScopedUser) {
    const project = await this.projects.find(id, user);
    this.projects.open(project);
    return project;
  }

  // ─── Content calendar ────────────────────────────────────────────────────

  async get(id: string, user: ScopedUser) {
    await this.projects.find(id, user);
    const [items, packages, link] = await Promise.all([
      this.prisma.contentItem.findMany({
        where: { projectId: id }, include: { assignee: { select: { id: true, name: true } }, files: fileFields }, orderBy: [{ day: { sort: 'asc', nulls: 'last' } }, { createdAt: 'asc' }], take: 5000,
      }),
      this.prisma.packageItem.findMany({ where: { projectId: id }, select: { kind: true, perMonth: true }, orderBy: { id: 'asc' } }),
      this.prisma.approvalLink.findUnique({ where: { projectId: id }, select: { token: true } }),
    ]);
    const all = hasRole(user, SEE_ALL);
    return { items: items.map((i) => ({ ...i, canRemove: all || i.createdById === user.id })), packages, token: link?.token || null, canPackage: all };
  }

  async savePackage(id: string, dto: PackageDto, user: ScopedUser) {
    const project = await this.open(id, user);
    if (!hasRole(user, SEE_ALL)) throw new ForbiddenException('Only managers can change the monthly package.');
    const lines = dto.lines.filter((l) => l.perMonth > 0);
    if (new Set(lines.map((l) => l.kind)).size !== lines.length) throw new BadRequestException('Each kind can be in the package once.');
    await this.prisma.$transaction([
      this.prisma.packageItem.deleteMany({ where: { projectId: id } }),
      this.prisma.packageItem.createMany({ data: lines.map((l) => ({ projectId: id, kind: l.kind, perMonth: l.perMonth })) }),
    ]);
    await this.projects.log(user, 'PROJECT_PACKAGE_SAVED', id, { name: project.name, package: lines });
    return lines;
  }

  private async item(id: string, contentId: string) {
    const found = await this.prisma.contentItem.findFirst({ where: { id: contentId, projectId: id } });
    if (!found) throw new NotFoundException('This content is no longer there.');
    return found;
  }

  private data(dto: ContentDto, old?: any) {
    const out: any = {
      kind: dto.kind, title: dto.title?.trim(), text: text(dto.text), platform: text(dto.platform), link: dto.link, day: dto.day, status: dto.status, assigneeId: dto.assigneeId, postedLink: dto.postedLink,
    };
    const status = out.status ?? old?.status;
    // The customer approved something else: ask again
    const changed = old?.status === 'approved' && ['title', 'text', 'link'].some((k) => out[k] !== undefined && (out[k] ?? null) !== (old[k] ?? null));
    if (changed && status === 'approved') out.status = 'approval';
    if ((out.status ?? old?.status) === 'approval' && old?.status !== 'approval') Object.assign(out, { customerNote: null, answeredBy: null, answeredAt: null });
    if (status === 'posted') {
      const today = indianDay();
      const day = out.day === undefined ? old?.day : out.day;
      if (!day || day > today) out.day = today;
    }
    return out;
  }

  async add(id: string, dto: ContentDto, user: ScopedUser) {
    const project = await this.open(id, user);
    const data = this.data(dto);
    if (!data.title || !data.kind) throw new BadRequestException('Enter a title.');
    if (dto.assigneeId) await this.projects.checkPerson(project.tenantId, dto.assigneeId);
    const saved = await this.prisma.contentItem.create({ data: { ...data, projectId: id, createdById: user.id } });
    await this.projects.addMember(id, dto.assigneeId, user);
    return saved;
  }

  async change(id: string, contentId: string, dto: ContentDto, user: ScopedUser) {
    const project = await this.open(id, user);
    const old = await this.item(id, contentId);
    if (dto.assigneeId && dto.assigneeId !== old.assigneeId) {
      await this.projects.checkPerson(project.tenantId, dto.assigneeId);
      await this.projects.addMember(id, dto.assigneeId, user);
    }
    return this.prisma.contentItem.update({ where: { id: contentId }, data: this.data(dto, old) });
  }

  async remove(id: string, contentId: string, user: ScopedUser) {
    await this.open(id, user);
    const old = await this.item(id, contentId);
    if (old.createdById !== user.id && !hasRole(user, SEE_ALL)) throw new ForbiddenException('Only the person who added this, or a manager, can delete it.');
    await this.prisma.contentItem.delete({ where: { id: contentId } });
    return { success: true };
  }

  // ─── Approval by the customer, without login ─────────────────────────────

  /** renew makes a new secret, so an old link that went to the wrong person stops working */
  async link(id: string, action: 'make' | 'renew' | 'stop', user: ScopedUser) {
    const project = await this.open(id, user);
    if (action === 'stop') {
      await this.prisma.approvalLink.deleteMany({ where: { projectId: id } });
      await this.projects.log(user, 'PROJECT_APPROVAL_LINK_STOPPED', id, { name: project.name });
      return { token: null };
    }
    const token = randomBytes(24).toString('base64url');
    const saved = await this.prisma.approvalLink.upsert({ where: { projectId: id }, create: { projectId: id, token }, update: action === 'renew' ? { token } : {} });
    if (saved.token === token) await this.projects.log(user, 'PROJECT_APPROVAL_LINK_MADE', id, { name: project.name });
    return { token: saved.token };
  }

  private async byToken(token: string) {
    const link = token && token.length <= 100 ? await this.prisma.approvalLink.findUnique({ where: { token }, include: { project: { include: { tenant: { select: { name: true, status: true } } } } } }) : null;
    if (!link || link.project.archivedAt || link.project.tenant.status !== 'active') throw new NotFoundException('This link does not work any more. Ask for a new one.');
    return link.project;
  }

  async publicPage(token: string) {
    const project = await this.byToken(token);
    const since = new Date(Date.now() - 30 * 86400000);
    const items = await this.prisma.contentItem.findMany({
      where: { projectId: project.id, OR: [{ status: 'approval' }, { status: { in: ['approved', 'change'] }, answeredAt: { gte: since } }] },
      select: { id: true, kind: true, title: true, text: true, platform: true, link: true, day: true, status: true, customerNote: true, answeredBy: true, files: fileFields },
      orderBy: [{ day: { sort: 'asc', nulls: 'last' } }, { createdAt: 'asc' }],
      take: 200,
    });
    return { company: project.tenant.name, project: project.name, items };
  }

  async publicFile(token: string, fileId: string) {
    const project = await this.byToken(token);
    const file = await this.prisma.projectFile.findFirst({ where: { id: fileId, projectId: project.id, content: { status: { in: SHOWN } } } });
    if (!file) throw new NotFoundException('This file is not there.');
    return file;
  }

  async answer(token: string, contentId: string, dto: ApprovalAnswerDto) {
    const project = await this.byToken(token);
    const note = dto.note?.trim() || null;
    if (dto.answer === 'change' && !note) throw new BadRequestException('Write what should be changed.');
    const status = dto.answer === 'approve' ? 'approved' : 'change';
    const { count } = await this.prisma.contentItem.updateMany({
      where: { id: contentId, projectId: project.id, status: 'approval' },
      data: { status, customerNote: note, answeredBy: dto.name.trim(), answeredAt: new Date() },
    });
    if (!count) throw new BadRequestException('This was already answered. Open the page again.');
    const item = await this.prisma.contentItem.findUniqueOrThrow({ where: { id: contentId } });
    await this.notices.send(project, [item.assigneeId, item.createdById, project.managerId], `${status === 'approved' ? 'Approved' : 'Change wanted'}: ${item.title}`,
      `${dto.name.trim()} answered for ${project.name}.${note ? ` ${note}` : ''}`);
    return { success: true, status };
  }

  // ─── Campaigns ───────────────────────────────────────────────────────────

  async campaigns(id: string, user: ScopedUser) {
    await this.projects.find(id, user);
    const all = hasRole(user, SEE_ALL);
    const rows = await this.prisma.campaign.findMany({ where: { projectId: id }, include: { figures: { orderBy: { day: 'desc' } } }, orderBy: { createdAt: 'asc' } });
    return rows.map((c) => ({ ...c, canRemove: all || c.createdById === user.id }));
  }

  private checkDays(dto: CampaignDto, old?: any) {
    const [start, end] = (['startDay', 'endDay'] as const).map((k) => (dto[k] === undefined ? old?.[k] : dto[k]));
    if (start && end && end < start) throw new BadRequestException('The end day is before the start day.');
  }

  async addCampaign(id: string, dto: CampaignDto, user: ScopedUser) {
    await this.open(id, user);
    if (!dto.name || !dto.platform) throw new BadRequestException('Enter the campaign name and the platform.');
    this.checkDays(dto);
    return this.prisma.campaign.create({ data: { ...dto, name: dto.name.trim(), platform: dto.platform.trim(), notes: text(dto.notes), projectId: id, createdById: user.id } });
  }

  private async campaign(id: string, campaignId: string) {
    const found = await this.prisma.campaign.findFirst({ where: { id: campaignId, projectId: id } });
    if (!found) throw new NotFoundException('This campaign is no longer there.');
    return found;
  }

  async changeCampaign(id: string, campaignId: string, dto: CampaignDto, user: ScopedUser) {
    await this.open(id, user);
    this.checkDays(dto, await this.campaign(id, campaignId));
    return this.prisma.campaign.update({ where: { id: campaignId }, data: { ...dto, name: dto.name?.trim(), platform: dto.platform?.trim(), notes: text(dto.notes) } });
  }

  async removeCampaign(id: string, campaignId: string, user: ScopedUser) {
    const project = await this.open(id, user);
    const old = await this.campaign(id, campaignId);
    if (old.createdById !== user.id && !hasRole(user, SEE_ALL)) throw new ForbiddenException('Only the person who added this campaign, or a manager, can delete it.');
    await this.prisma.campaign.delete({ where: { id: campaignId } });
    await this.projects.log(user, 'PROJECT_CAMPAIGN_REMOVED', id, null, { name: project.name, campaign: old.name });
    return { success: true };
  }

  /** Typed or from Excel. The same campaign and day again replaces the old figures, so a sheet can be sent twice. */
  async saveFigures(id: string, rows: FigureDto[], user: ScopedUser) {
    await this.open(id, user);
    const today = indianDay();
    const late = rows.findIndex((r) => r.day > today);
    if (late >= 0) throw new BadRequestException(`Row ${late + 1}: the day is in the future.`);
    let added = 0;
    await this.prisma.$transaction(async (tx) => {
      const there = await tx.campaign.findMany({ where: { projectId: id } });
      const done = new Map<string, { campaignId: string; day: string; spend: number; leads: number; clicks: number | null }>();
      for (const [n, r] of rows.entries()) {
        let c = r.campaignId ? there.find((x) => x.id === r.campaignId) : undefined;
        if (r.campaignId && !c) throw new BadRequestException('This campaign is no longer there.');
        if (!c) {
          const name = r.campaign?.trim();
          if (!name) throw new BadRequestException(`Row ${n + 1}: the campaign name is missing.`);
          const same = there.filter((x) => lower(x.name) === lower(name) && (!r.platform || lower(x.platform) === lower(r.platform)));
          if (same.length > 1) throw new BadRequestException(`Row ${n + 1}: more than one campaign is named "${name}". Add the platform too.`);
          c = same[0];
          if (!c) {
            c = await tx.campaign.create({ data: { projectId: id, name, platform: r.platform?.trim() || 'Other', createdById: user.id } });
            there.push(c);
            added++;
          }
        }
        // Ad sets of one campaign can be on several rows of the same day
        const key = `${c.id}|${r.day}`;
        const sum = done.get(key) || { campaignId: c.id, day: r.day, spend: 0, leads: 0, clicks: null };
        sum.spend = Math.round((sum.spend + r.spend) * 100) / 100;
        sum.leads += r.leads;
        if (r.clicks !== undefined) sum.clicks = (sum.clicks || 0) + r.clicks;
        done.set(key, sum);
      }
      for (const f of done.values()) await tx.campaignFigure.upsert({ where: { campaignId_day: { campaignId: f.campaignId, day: f.day } }, create: f, update: f });
    }, TX);
    return { rows: rows.length, campaignsAdded: added };
  }

  async removeFigure(id: string, figureId: string, user: ScopedUser) {
    await this.open(id, user);
    await this.prisma.campaignFigure.deleteMany({ where: { id: figureId, campaign: { projectId: id } } });
    return { success: true };
  }
}
