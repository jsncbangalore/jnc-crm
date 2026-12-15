import { Controller, Get, NotFoundException, Param, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { RolesGuard } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { PageAccess } from '../auth/page-access.decorator';
import { ScopedUser } from '../auth/scoping.service';
import { LeadSourcesService } from './lead-sources.service';
import { SOURCES, SourceKey, pageOf } from './lead-sources.util';

/** The numbers and lists on the Settings pages Lead analytics and Mail accounts */
@Controller()
@UseGuards(AuthGuard('jwt'), RolesGuard)
export class LeadSourcesController {
  constructor(private readonly service: LeadSourcesService) {}

  @Get('lead-sources/:key')
  @PageAccess('lead_setup')
  overview(@Param('key') key: string, @Query('page') page: string, @CurrentUser() user: ScopedUser) {
    if (key !== 'all' && key !== 'other' && !Object.prototype.hasOwnProperty.call(SOURCES, key)) throw new NotFoundException('This page was not found.');
    return this.service.overview(key as SourceKey | 'all' | 'other', user, pageOf(page));
  }

  @Get('sent-mail')
  @PageAccess('mail_settings')
  sentMail(@Query('failed') failed: string, @Query('page') page: string, @CurrentUser() user: ScopedUser) {
    return this.service.sentMail(user, failed === '1', pageOf(page));
  }
}
