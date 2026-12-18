import { BadRequestException, Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../auth/current-user.decorator';
import { AuthGuard } from '@nestjs/passport';
import { PageAccess } from '../auth/page-access.decorator';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { OverviewService } from './overview.service';
import { CompanyIdPipe } from './company-id.pipe';
import { InsightsService } from './insights.service';

const DAY = 86400000;

@Controller('platform/overview')
@UseGuards(AuthGuard('jwt'), RolesGuard)
@Roles('platform_super_admin')
export class OverviewController {
  constructor(private readonly overview: OverviewService, private readonly insights: InsightsService) {}

  /** `dayStart`: the start of today on the reader's clock, as an ISO time */
  @Get()
  @PageAccess('platform_home')
  home(@Query('dayStart') dayStart?: string) {
    const start = dayStart ? new Date(dayStart) : new Date(new Date().setHours(0, 0, 0, 0));
    if (Number.isNaN(start.getTime()) || Math.abs(start.getTime() - Date.now()) > 2 * DAY) throw new BadRequestException('dayStart must be the start of today.');
    return this.overview.home(start, new Date(start.getTime() + DAY - 1));
  }

  /** The analysis page behind one number of the Home page */
  @Get('insights/:metric')
  @PageAccess('platform_home')
  insight(@Param('metric') metric: string, @Query('dayStart') dayStart: string | undefined, @CurrentUser() user: any) {
    const start = dayStart ? new Date(dayStart) : new Date(new Date().setHours(0, 0, 0, 0));
    if (Number.isNaN(start.getTime()) || Math.abs(start.getTime() - Date.now()) > 2 * DAY) throw new BadRequestException('dayStart must be the start of today.');
    return this.insights.get(metric, start, user);
  }

  @Get('search')
  @PageAccess('platform_home')
  search(@Query('q') q: string | undefined, @CurrentUser() user: any) {
    const text = (q || '').trim();
    if (text.length < 2 || text.length > 80) return { companies: [], people: [], feedback: [], errors: [] };
    return this.overview.search(text, user);
  }

  @Get('companies/:id')
  @PageAccess('platform_companies')
  company(@Param('id', CompanyIdPipe) id: string) {
    return this.overview.company(id);
  }
}
