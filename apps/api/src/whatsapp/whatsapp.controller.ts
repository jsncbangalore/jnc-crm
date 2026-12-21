import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { Throttle } from '@nestjs/throttler';
import { RolesGuard } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { PageAccess } from '../auth/page-access.decorator';
import { ScopedUser } from '../auth/scoping.service';
import { requireTenantId } from '../common/tenant.util';
import { pageOf } from '../lead-sources/lead-sources.util';
import { AppSecretDto, ConnectWhatsAppDto, LimitDto, ReplyDto, TestWhatsAppDto } from './whatsapp.dto';
import { WhatsAppService } from './whatsapp.service';

/** Each client company connects its own WhatsApp account. The token is never sent back to the browser. */
@Controller('whatsapp')
@UseGuards(AuthGuard('jwt'), RolesGuard)
export class WhatsAppController {
  constructor(private readonly service: WhatsAppService) {}

  @Get() @PageAccess('lead_setup')
  status(@CurrentUser() user: ScopedUser) {
    return this.service.status(user);
  }

  @Post('connect') @HttpCode(200) @PageAccess('lead_setup') @Throttle({ default: { limit: 10, ttl: 60_000 } })
  connect(@Body() dto: ConnectWhatsAppDto, @CurrentUser() user: ScopedUser) {
    return this.service.connect(dto, user);
  }

  @Post('check') @HttpCode(200) @PageAccess('lead_setup') @Throttle({ default: { limit: 6, ttl: 60_000 } })
  check(@CurrentUser() user: ScopedUser) {
    return this.service.checkNow(user);
  }

  @Get('received') @PageAccess('lead_setup')
  received(@Query('since') since: string, @CurrentUser() user: ScopedUser) {
    return this.service.received(user, new Date(since));
  }

  @Patch('limit') @PageAccess('lead_setup')
  limit(@Body() dto: LimitDto, @CurrentUser() user: ScopedUser) {
    return this.service.setLimit(dto.dailyLimit, user);
  }

  @Post('app-secret') @HttpCode(200) @PageAccess('lead_setup')
  async secret(@Body() dto: AppSecretDto, @CurrentUser() user: ScopedUser) {
    await this.service.saveAppSecret(requireTenantId(user), dto.appSecret);
    return { ok: true };
  }

  @Delete() @PageAccess('lead_setup')
  disconnect(@CurrentUser() user: ScopedUser) {
    return this.service.disconnect(user);
  }

  @Get('templates') @PageAccess('lead_setup')
  templates(@CurrentUser() user: ScopedUser) {
    return this.service.templates(requireTenantId(user));
  }

  @Post('test') @HttpCode(200) @PageAccess('lead_setup') @Throttle({ default: { limit: 5, ttl: 60_000 } })
  test(@Body() dto: TestWhatsAppDto, @CurrentUser() user: ScopedUser) {
    return this.service.test(dto, user);
  }

  @Get('log') @PageAccess('lead_setup')
  log(@Query('failed') failed: string, @Query('page') page: string, @CurrentUser() user: ScopedUser) {
    return this.service.log(user, failed === '1', pageOf(page));
  }

  @Get('lead/:id') @PageAccess('leads')
  talk(@Param('id') id: string, @CurrentUser() user: ScopedUser) {
    return this.service.talk(id, user);
  }

  @Post('lead/:id') @HttpCode(200) @PageAccess('leads') @Throttle({ default: { limit: 30, ttl: 60_000 } })
  reply(@Param('id') id: string, @Body() dto: ReplyDto, @CurrentUser() user: ScopedUser) {
    return this.service.reply(id, dto.text, user);
  }
}
