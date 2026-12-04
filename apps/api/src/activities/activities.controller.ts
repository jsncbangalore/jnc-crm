import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Param,
  Body,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { CurrentUser } from '../auth/current-user.decorator';
import { ScopedUser } from '../auth/scoping.service';
import { ActivitiesService } from './activities.service';
import { PageAccess } from '../auth/page-access.decorator';
import {
  CreateProjectDto,
  UpdateProjectDto,
  AssignMembersDto,
  CreateWorkEntryDto,
  UpdateWorkEntryDto,
  ListWorkEntriesQueryDto,
} from './dto/project.dto';

@Controller('activities')
@UseGuards(AuthGuard('jwt'), RolesGuard)
@PageAccess('daily_activities')
@Roles(
  'platform_super_admin',
  'platform_admin',
  'tenant_admin',
  'administrator',
  'admin',
  'sub_administrator',
  'sub_admin',
  'project_manager',
  'developer_lead',
  'store_inventory_manager',
  'store_manager',
  'finance_specialist',
  'finance',
  'accountant',
  'sales_representative',
  'employee',
  'developer',
)
export class ActivitiesController {
  constructor(private readonly activitiesService: ActivitiesService) {}

  // ─── Projects ────────────────────────────────────────────────────────────────

  @Get('projects')
  async listProjects(@CurrentUser() user: ScopedUser) {
    return this.activitiesService.listProjects(user);
  }

  @Post('projects')
  async createProject(@Body() body: CreateProjectDto, @CurrentUser() user: ScopedUser) {
    return this.activitiesService.createProject(user, body);
  }

  @Put('projects/:id')
  async updateProject(
    @Param('id') id: string,
    @Body() body: UpdateProjectDto,
    @CurrentUser() user: ScopedUser,
  ) {
    return this.activitiesService.updateProject(user, id, body);
  }

  @Delete('projects/:id')
  async deleteProject(@Param('id') id: string, @CurrentUser() user: ScopedUser) {
    return this.activitiesService.deleteProject(user, id);
  }

  // ─── Member Assignment ───────────────────────────────────────────────────────

  @Get('assignable-users')
  async getAssignableUsers(@CurrentUser() user: ScopedUser) {
    return this.activitiesService.getAssignableUsers(user);
  }

  @Post('projects/:id/assign')
  async assignMembers(
    @Param('id') projectId: string,
    @Body() body: AssignMembersDto,
    @CurrentUser() user: ScopedUser,
  ) {
    return this.activitiesService.assignMembers(user, projectId, body.memberIds || []);
  }

  // ─── Daily Work Entries (typed rows; your own, today only) ────────────────────

  @Get('entries')
  async listEntries(@Query() query: ListWorkEntriesQueryDto, @CurrentUser() user: ScopedUser) {
    return this.activitiesService.listEntries(user, query);
  }

  /** Your own work row for today, in your own folder; the project is optional. */
  @Post('entries')
  async createMyEntry(@Body() body: CreateWorkEntryDto, @CurrentUser() user: ScopedUser) {
    return this.activitiesService.createEntry(user, body.projectId || null, body);
  }

  @Post('projects/:projectId/entries')
  async createEntry(
    @Param('projectId') projectId: string,
    @Body() body: CreateWorkEntryDto,
    @CurrentUser() user: ScopedUser,
  ) {
    return this.activitiesService.createEntry(user, projectId, body);
  }

  @Put('entries/:id')
  async updateEntry(
    @Param('id') id: string,
    @Body() body: UpdateWorkEntryDto,
    @CurrentUser() user: ScopedUser,
  ) {
    return this.activitiesService.updateEntry(user, id, body);
  }

  @Delete('entries/:id')
  async deleteEntry(@Param('id') id: string, @CurrentUser() user: ScopedUser) {
    return this.activitiesService.deleteEntry(user, id);
  }

  // ─── Earlier Excel uploads (read-only; uploading is no longer possible) ───────

  @Get('projects/:projectId/logs')
  async listLogs(@Param('projectId') projectId: string, @CurrentUser() user: ScopedUser) {
    return this.activitiesService.listLogs(user, projectId);
  }

  @Delete('projects/:projectId/logs/:logId')
  async deleteLog(
    @Param('projectId') projectId: string,
    @Param('logId') logId: string,
    @CurrentUser() user: ScopedUser,
  ) {
    return this.activitiesService.deleteLog(user, projectId, logId);
  }
}
