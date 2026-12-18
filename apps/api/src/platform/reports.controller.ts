import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { PageAccess } from '../auth/page-access.decorator';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { ReportsService } from './reports.service';

/** Everyone in the platform team may read reports; feedback and error parts follow the person's access */
@Controller('platform/reports')
@UseGuards(AuthGuard('jwt'), RolesGuard)
@Roles('platform_super_admin')
@PageAccess('platform_reports')
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get('usage')
  usage(@Query('weeks') weeks?: string) {
    const w = Number(weeks);
    return this.reports.usage([4, 8, 12].includes(w) ? w : 8);
  }

  @Get('growth')
  growth() {
    return this.reports.growth();
  }

  @Get('support')
  support(@CurrentUser() user: any) {
    return this.reports.support(user);
  }
}
