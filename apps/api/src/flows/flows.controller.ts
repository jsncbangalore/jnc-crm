import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { pageOf } from '../lead-sources/lead-sources.util';
import { AuthGuard } from '@nestjs/passport';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { CurrentUser } from '../auth/current-user.decorator';
import { PageAccess } from '../auth/page-access.decorator';
import { ScopedUser } from '../auth/scoping.service';
import { SaveFlowDto, SwitchFlowDto, TestMessageDto, TryFlowDto } from './flows.dto';
import { FlowsService } from './flows.service';

@Controller('flows')
@UseGuards(AuthGuard('jwt'), RolesGuard)
@PageAccess('lead_setup')
@Roles('tenant_admin', 'admin', 'sub_administrator', 'sub_admin', 'developer_lead', 'developer')
export class FlowsController {
  constructor(private readonly flows: FlowsService) {}

  @Get()
  list(@CurrentUser() user: ScopedUser) {
    return this.flows.list(user);
  }

  @Get('history')
  history(@Query('problems') problems: string, @Query('page') page: string, @CurrentUser() user: ScopedUser) {
    return this.flows.history(user, problems === '1', pageOf(page));
  }

  @Post()
  create(@Body() dto: SaveFlowDto, @CurrentUser() user: ScopedUser) {
    return this.flows.create(dto, user);
  }

  @Post('try')
  @HttpCode(200)
  tryOut(@Body() dto: TryFlowDto, @CurrentUser() user: ScopedUser) {
    return this.flows.tryOut(dto, user);
  }

  @Post('test-email')
  @HttpCode(200)
  testEmail(@Body() dto: TestMessageDto, @CurrentUser() user: ScopedUser) {
    return this.flows.testEmail(dto, user);
  }

  @Get(':id/runs')
  runs(@Param('id') id: string, @CurrentUser() user: ScopedUser) {
    return this.flows.runs(id, user);
  }

  @Patch(':id')
  update(@Param('id') id: string, @Body() dto: SaveFlowDto, @CurrentUser() user: ScopedUser) {
    return this.flows.update(id, dto, user);
  }

  @Post(':id/switch')
  @HttpCode(200)
  setOn(@Param('id') id: string, @Body() dto: SwitchFlowDto, @CurrentUser() user: ScopedUser) {
    return this.flows.setOn(id, dto.on, user);
  }

  @Delete(':id')
  remove(@Param('id') id: string, @CurrentUser() user: ScopedUser) {
    return this.flows.remove(id, user);
  }
}
