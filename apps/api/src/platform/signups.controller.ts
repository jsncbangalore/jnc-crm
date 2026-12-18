import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { PageAccess } from '../auth/page-access.decorator';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { SignupListDto, TenantNoteDto } from './signups.dto';
import { SignupsService } from './signups.service';
import { CompanyIdPipe } from './company-id.pipe';
import { PlatformNeeds, PlatformOwnerGuard } from './platform-owner.guard';

@Controller('platform/signups')
@UseGuards(AuthGuard('jwt'), RolesGuard, PlatformOwnerGuard)
@PlatformNeeds('signups')
@Roles('platform_super_admin')
@PageAccess('platform_signups')
export class SignupsController {
  constructor(private readonly signups: SignupsService) {}

  @Get()
  list(@Query() q: SignupListDto) {
    return this.signups.list(Number(q.days || 30));
  }

  @Get('demo-requests')
  demoRequests(@Query() q: SignupListDto) {
    return this.signups.demoRequests(Number(q.days || 30));
  }

  @Get(':tenantId/notes')
  @PlatformNeeds('notes')
  notes(@Param('tenantId', CompanyIdPipe) tenantId: string) {
    return this.signups.notes(tenantId);
  }

  @Post(':tenantId/notes')
  @PlatformNeeds('notes')
  addNote(@Param('tenantId', CompanyIdPipe) tenantId: string, @Body() dto: TenantNoteDto, @CurrentUser() user: any) {
    return this.signups.addNote(tenantId, dto.text, dto.nextCallAt, user);
  }
}
