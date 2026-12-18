import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, HttpCode, HttpStatus, Post, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { Throttle } from '@nestjs/throttler';
import { IsIn, IsString, MaxLength, MinLength } from 'class-validator';
import { Transform } from 'class-transformer';
import { AuthOnly } from '../auth/page-access.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { PrismaService } from '../prisma/prisma.service';
import { requireTenantId } from '../common/tenant.util';

const ADMINS = ['administrator', 'tenant_admin', 'admin'];
const HOURS = [1, 24, 72, 168];

class GiveAccessDto {
  @IsIn(HOURS, { message: 'Choose 1 hour, 1 day, 3 days or 7 days.' })
  hours: number;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(5, { message: 'Write what the problem is (at least 5 letters), so the CRM team knows what to look at.' })
  @MaxLength(1000, { message: 'This is too long. Use up to 1000 letters.' })
  problem: string;
}

/**
 * Settings > Help > Give the CRM team access. Only the company's administrators give or stop it,
 * and only themselves: never someone of the CRM team who is inside the company.
 */
@Controller('support-access')
@UseGuards(AuthGuard('jwt'), RolesGuard)
@AuthOnly()
export class SupportAccessController {
  constructor(private readonly prisma: PrismaService) {}

  private admin(user: any) {
    if (user.isImpersonating) throw new ForbiddenException('Only the company itself can give or stop access.');
    if (!ADMINS.includes(user.role)) throw new ForbiddenException('Only an administrator of your company can give the CRM team access.');
  }

  @Get()
  async status(@CurrentUser() user: any) {
    const tenantId = requireTenantId(user);
    const [t, visits] = await Promise.all([
      this.prisma.tenant.findUnique({ where: { id: tenantId }, select: { supportAccessUntil: true, supportAccessGiven: true, supportAccessByName: true, supportAccessReason: true } }),
      this.prisma.auditLog.findMany({ where: { tenantId, action: { in: ['IMPERSONATION_START', 'SUPPORT_ACCESS_GIVEN', 'SUPPORT_ACCESS_STOPPED'] } }, orderBy: { timestamp: 'desc' }, take: 30, select: { id: true, action: true, actorName: true, timestamp: true } }),
    ]);
    const open = Boolean(t?.supportAccessUntil && t.supportAccessUntil > new Date());
    return {
      open,
      until: open ? t!.supportAccessUntil : null,
      given: open ? t!.supportAccessGiven : null,
      byName: open ? t!.supportAccessByName : null,
      problem: open ? t!.supportAccessReason : null,
      mayChange: ADMINS.includes(user.role) && !user.isImpersonating,
      history: visits.map((v) => ({ id: v.id, what: v.action === 'IMPERSONATION_START' ? 'visit' : v.action === 'SUPPORT_ACCESS_GIVEN' ? 'given' : 'stopped', who: v.actorName, at: v.timestamp })),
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
    await this.prisma.tenant.update({ where: { id: tenantId }, data: { supportAccessUntil: until, supportAccessGiven: now, supportAccessByName: user.name || 'Administrator', supportAccessReason: dto.problem } });
    await this.prisma.auditLog.create({ data: { tenantId, actorId: user.id, actorName: user.name, action: 'SUPPORT_ACCESS_GIVEN', entityName: 'Tenant', entityId: tenantId, afterState: JSON.stringify({ until: until.toISOString(), problem: dto.problem }) } }).catch(() => undefined);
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
