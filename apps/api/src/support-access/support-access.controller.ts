import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, HttpCode, HttpStatus, Post, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { Throttle } from '@nestjs/throttler';
import { IsIn, IsOptional, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';
import { Transform } from 'class-transformer';
import { AuthOnly } from '../auth/page-access.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { PrismaService } from '../prisma/prisma.service';
import { requireTenantId } from '../common/tenant.util';
import { ADMINS, changeInWords, pageInWords, SupportAccessService } from './support-access.service';

const HOURS = [1, 24, 72, 168];

class GiveAccessDto {
  @IsIn(HOURS, { message: 'Choose 1 hour, 1 day, 3 days or 7 days.' })
  hours: number;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(5, { message: 'Write what the problem is (at least 5 letters), so the CRM team knows what to look at.' })
  @MaxLength(1000, { message: 'This is too long. Use up to 1000 letters.' })
  problem: string;

  /** look: the CRM team can see but not change anything; fix: they may change things */
  @IsOptional()
  @IsIn(['look', 'fix'], { message: 'Choose "Look only" or "Can fix things".' })
  mode?: string;

  /** The chat this access is for */
  @IsOptional()
  @IsUUID()
  chatId?: string;
}

class ExtendDto {
  @IsIn([24], { message: 'Access can be made longer by 1 day at a time.' })
  hours: number;
}

class PageDto {
  @IsString()
  @MaxLength(200)
  path: string;
}

const LOGGED = ['IMPERSONATION_START', 'SUPPORT_ACCESS_GIVEN', 'SUPPORT_ACCESS_EXTENDED', 'SUPPORT_ACCESS_STOPPED', 'SUPPORT_ACCESS_ENDED', 'IMPERSONATED_PAGE', 'IMPERSONATED_POST', 'IMPERSONATED_PUT', 'IMPERSONATED_PATCH', 'IMPERSONATED_DELETE'];
const parse = (x: string | null) => { try { return JSON.parse(x || '{}'); } catch { return {}; } };

/**
 * Settings > Help > Give the CRM team access. Only the company's administrators give or stop it,
 * and only themselves: never someone of the CRM team who is inside the company.
 */
@Controller('support-access')
@UseGuards(AuthGuard('jwt'), RolesGuard)
@AuthOnly()
export class SupportAccessController {
  constructor(private readonly prisma: PrismaService, private readonly access: SupportAccessService) {}

  private admin(user: any) {
    if (user.isImpersonating) throw new ForbiddenException('Only the company itself can give or stop access.');
    if (!ADMINS.includes(user.role)) throw new ForbiddenException('Only an administrator of your company can give the CRM team access.');
  }

  @Get()
  async status(@CurrentUser() user: any) {
    const tenantId = requireTenantId(user);
    const [t, rows] = await Promise.all([
      this.prisma.tenant.findUnique({ where: { id: tenantId }, select: { supportAccessUntil: true, supportAccessGiven: true, supportAccessByName: true, supportAccessReason: true, supportAccessMode: true, supportAccessChatId: true } }),
      this.prisma.auditLog.findMany({ where: { tenantId, action: { in: LOGGED }, timestamp: { gte: new Date(Date.now() - 60 * 86400000) } }, orderBy: { timestamp: 'asc' }, take: 2000, select: { id: true, action: true, actorName: true, timestamp: true, afterState: true } }),
    ]);
    const open = Boolean(t?.supportAccessUntil && t.supportAccessUntil > new Date());
    // Visits with what happened in them; the CRM team has no names here
    type Item = { id: string; what: string; who: string | null; at: Date; pages?: { label: string; count: number }[]; changes?: { label: string; at: Date }[] };
    const items: Item[] = [];
    let visit: Item | null = null;
    for (const r of rows) {
      if (r.action === 'IMPERSONATION_START') { visit = { id: r.id, what: 'visit', who: null, at: r.timestamp, pages: [], changes: [] }; items.push(visit); continue; }
      if (r.action === 'IMPERSONATED_PAGE') {
        if (!visit) continue;
        const label = pageInWords(String(parse(r.afterState).path || ''));
        const p = visit.pages!.find((x) => x.label === label);
        if (p) p.count += 1; else visit.pages!.push({ label, count: 1 });
        continue;
      }
      if (r.action.startsWith('IMPERSONATED_')) {
        if (!visit) continue;
        const st = parse(r.afterState);
        if (/^\/api\/v1\/(inside|client-errors|auth)\b/.test(String(st.path || ''))) continue;
        visit.changes!.push({ label: changeInWords(String(st.method || r.action.slice(13)), String(st.path || '')), at: r.timestamp });
        continue;
      }
      const what = { SUPPORT_ACCESS_GIVEN: 'given', SUPPORT_ACCESS_EXTENDED: 'extended', SUPPORT_ACCESS_STOPPED: 'stopped', SUPPORT_ACCESS_ENDED: 'ended' }[r.action] || 'given';
      items.push({ id: r.id, what, who: what === 'ended' ? null : r.actorName, at: r.timestamp });
      if (what === 'stopped' || what === 'ended') visit = null;
    }
    const chat = open && t?.supportAccessChatId ? await this.prisma.feedback.findFirst({ where: { id: t.supportAccessChatId, tenantId }, select: { id: true, text: true } }) : null;
    const mayChange = ADMINS.includes(user.role) && !user.isImpersonating;
    return {
      open,
      until: open ? t!.supportAccessUntil : null,
      given: open ? t!.supportAccessGiven : null,
      byName: open ? t!.supportAccessByName : null,
      problem: open ? t!.supportAccessReason : null,
      mode: open ? (t!.supportAccessMode === 'look' ? 'look' : 'fix') : null,
      chat: chat && mayChange ? { id: chat.id, text: chat.text.slice(0, 120) } : null,
      mayChange,
      // the admin's own chats, to choose which one the access is for
      chats: mayChange ? (await this.prisma.feedback.findMany({ where: { tenantId, userId: user.id, status: { not: 'solved' } }, orderBy: { lastAt: 'desc' }, take: 10, select: { id: true, text: true } })).map((f) => ({ id: f.id, text: f.text.slice(0, 120) })) : [],
      history: items.reverse().slice(0, 30),
    };
  }

  @Post()
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 20, ttl: 600000 } })
  async give(@Body() dto: GiveAccessDto, @CurrentUser() user: any) {
    this.admin(user);
    const tenantId = requireTenantId(user);
    const now = new Date();
    const until = new Date(now.getTime() + dto.hours * 3600000);
    const mode = dto.mode === 'look' ? 'look' : 'fix';
    const chat = dto.chatId ? await this.prisma.feedback.findFirst({ where: { id: dto.chatId, tenantId, userId: user.id }, select: { id: true } }) : null;
    if (dto.chatId && !chat) throw new BadRequestException('This chat was not found.');
    await this.prisma.tenant.update({ where: { id: tenantId }, data: { supportAccessUntil: until, supportAccessGiven: now, supportAccessByName: user.name || 'Administrator', supportAccessReason: dto.problem, supportAccessMode: mode, supportAccessChatId: chat?.id || null } });
    await this.prisma.auditLog.create({ data: { tenantId, actorId: user.id, actorName: user.name, action: 'SUPPORT_ACCESS_GIVEN', entityName: 'Tenant', entityId: tenantId, afterState: JSON.stringify({ until: until.toISOString(), problem: dto.problem, mode }) } }).catch(() => undefined);
    if (chat) {
      // the CRM team sees it in the chat too
      await this.prisma.$transaction([
        this.prisma.feedbackMessage.create({ data: { feedbackId: chat.id, fromPlatform: false, authorId: user.id, authorName: user.name || 'User', text: `Gave the CRM team access until ${this.access.when(until)} (${mode === 'look' ? 'look only' : 'can fix things'}).` } }),
        this.prisma.feedback.update({ where: { id: chat.id }, data: { lastAt: now } }),
      ]).catch(() => undefined);
    }
    return this.status(user);
  }

  /** One more day while access is open */
  @Post('extend')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 20, ttl: 600000 } })
  async extend(@Body() dto: ExtendDto, @CurrentUser() user: any) {
    this.admin(user);
    const tenantId = requireTenantId(user);
    const t = await this.prisma.tenant.findUnique({ where: { id: tenantId }, select: { supportAccessUntil: true } });
    if (!t?.supportAccessUntil || t.supportAccessUntil <= new Date()) throw new BadRequestException('The CRM team has no access right now. Give access first.');
    const until = new Date(t.supportAccessUntil.getTime() + dto.hours * 3600000);
    if (until.getTime() - Date.now() > 8 * 86400000) throw new BadRequestException('Access can be given for at most 8 days ahead.');
    await this.prisma.tenant.update({ where: { id: tenantId }, data: { supportAccessUntil: until } });
    await this.prisma.auditLog.create({ data: { tenantId, actorId: user.id, actorName: user.name, action: 'SUPPORT_ACCESS_EXTENDED', entityName: 'Tenant', entityId: tenantId, afterState: JSON.stringify({ until: until.toISOString() }) } }).catch(() => undefined);
    return this.status(user);
  }

  @Delete()
  async stop(@CurrentUser() user: any) {
    this.admin(user);
    const tenantId = requireTenantId(user);
    const t = await this.prisma.tenant.findUnique({ where: { id: tenantId }, select: { supportAccessUntil: true } });
    if (!t?.supportAccessUntil || t.supportAccessUntil <= new Date()) throw new BadRequestException('The CRM team has no access right now.');
    await this.prisma.tenant.update({ where: { id: tenantId }, data: { supportAccessUntil: new Date() } });
    await this.prisma.auditLog.create({ data: { tenantId, actorId: user.id, actorName: user.name, action: 'SUPPORT_ACCESS_STOPPED', entityName: 'Tenant', entityId: tenantId } }).catch(() => undefined);
    return this.status(user);
  }
}

/** While the CRM team is inside a company, the CRM tells which page they opened (for the company's Help > Access) */
@Controller('inside')
@UseGuards(AuthGuard('jwt'), RolesGuard)
@AuthOnly()
export class InsideController {
  constructor(private readonly prisma: PrismaService) {}

  @Post('page')
  @HttpCode(HttpStatus.NO_CONTENT)
  @Throttle({ default: { limit: 120, ttl: 60000 } })
  async page(@Body() dto: PageDto, @CurrentUser() user: any) {
    if (!user?.isImpersonating || !user.tenantId) return;
    const path = dto.path.split(/[?#]/)[0].slice(0, 200);
    const last = await this.prisma.auditLog.findFirst({ where: { tenantId: user.tenantId, action: 'IMPERSONATED_PAGE' }, orderBy: { timestamp: 'desc' }, select: { afterState: true, timestamp: true } });
    if (last && parse(last.afterState).path === path && Date.now() - last.timestamp.getTime() < 60000) return;
    await this.prisma.auditLog.create({ data: { tenantId: user.tenantId, actorId: user.id, actorName: 'CRM team', action: 'IMPERSONATED_PAGE', entityName: 'Page', entityId: 'N/A', afterState: JSON.stringify({ path }) } }).catch(() => undefined);
  }
}
