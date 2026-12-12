import { Body, Controller, Delete, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { RolesGuard } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { PageAccess } from '../auth/page-access.decorator';
import { ScopedUser } from '../auth/scoping.service';
import {
  AddPartsDto, AddProductDto, ChangePartDto, CopyPartsDto, CreateProjectDto, LinkDocumentDto, MergeProjectDto, MoveProjectStockDto, RemovePartsDto, SaveTaskDto, SaveTemplateDto,
  UnlinkDocumentDto, UpdateProjectDto, UpdateTaskDto, UseTemplateDto,
} from './projects.dto';
import { ProjectPartsService } from './project-parts.service';
import { ProjectTemplatesService } from './project-templates.service';
import { ProjectsService } from './projects.service';

/** Open to everyone who has Daily Activities (every role). The service limits what each person sees and changes. */
@Controller('projects')
@UseGuards(AuthGuard('jwt'), RolesGuard)
@PageAccess('daily_activities')
export class ProjectsController {
  constructor(
    private readonly projects: ProjectsService,
    private readonly parts: ProjectPartsService,
    private readonly templates: ProjectTemplatesService,
  ) {}

  @Get()
  list(@CurrentUser() user: ScopedUser) {
    return this.projects.list(user);
  }

  @Get('options')
  options(@CurrentUser() user: ScopedUser) {
    return this.projects.options(user);
  }

  @Get('people')
  people(@CurrentUser() user: ScopedUser) {
    return this.projects.people(user);
  }

  @Post()
  create(@Body() dto: CreateProjectDto, @CurrentUser() user: ScopedUser) {
    return this.templates.createProject(dto, user);
  }

  @Get('items')
  items(@CurrentUser() user: ScopedUser) {
    return this.parts.choices(user);
  }

  @Get('templates')
  listTemplates(@CurrentUser() user: ScopedUser) {
    return this.templates.list(user);
  }

  @Post('templates')
  saveTemplate(@Body() dto: SaveTemplateDto, @CurrentUser() user: ScopedUser) {
    return this.templates.save(dto, user);
  }

  @Post('templates/:templateId/remove')
  removeTemplate(@Param('templateId') templateId: string, @CurrentUser() user: ScopedUser) {
    return this.templates.remove(templateId, user);
  }

  @Get(':id')
  get(@Param('id') id: string, @CurrentUser() user: ScopedUser) {
    return this.projects.get(id, user);
  }

  @Patch(':id')
  update(@Param('id') id: string, @Body() dto: UpdateProjectDto, @CurrentUser() user: ScopedUser) {
    return this.projects.update(id, dto, user);
  }

  @Post(':id/archive')
  archive(@Param('id') id: string, @CurrentUser() user: ScopedUser) {
    return this.projects.setArchived(id, true, user);
  }

  @Post(':id/restore')
  restore(@Param('id') id: string, @CurrentUser() user: ScopedUser) {
    return this.projects.setArchived(id, false, user);
  }

  @Post(':id/merge')
  merge(@Param('id') id: string, @Body() dto: MergeProjectDto, @CurrentUser() user: ScopedUser) {
    return this.projects.merge(id, dto.intoId, user);
  }

  @Delete(':id')
  remove(@Param('id') id: string, @CurrentUser() user: ScopedUser) {
    return this.projects.remove(id, user);
  }

  @Post(':id/documents')
  link(@Param('id') id: string, @Body() dto: LinkDocumentDto, @CurrentUser() user: ScopedUser) {
    return this.projects.link(id, dto, user);
  }

  @Post(':id/documents/remove')
  unlink(@Param('id') id: string, @Body() dto: UnlinkDocumentDto, @CurrentUser() user: ScopedUser) {
    return this.projects.unlink(id, dto, user);
  }

  @Post(':id/template')
  useTemplate(@Param('id') id: string, @Body() dto: UseTemplateDto, @CurrentUser() user: ScopedUser) {
    return this.templates.apply(id, dto.templateId, user);
  }

  @Get(':id/parts')
  listParts(@Param('id') id: string, @CurrentUser() user: ScopedUser) {
    return this.parts.list(id, user);
  }

  @Post(':id/parts')
  addParts(@Param('id') id: string, @Body() dto: AddPartsDto, @CurrentUser() user: ScopedUser) {
    return this.parts.add(id, dto, user);
  }

  @Post(':id/parts/from-product')
  addProduct(@Param('id') id: string, @Body() dto: AddProductDto, @CurrentUser() user: ScopedUser) {
    return this.parts.addProduct(id, dto, user);
  }

  @Post(':id/parts/copy')
  copyParts(@Param('id') id: string, @Body() dto: CopyPartsDto, @CurrentUser() user: ScopedUser) {
    return this.parts.copy(id, dto.fromId, user);
  }

  @Post(':id/parts/remove')
  removeParts(@Param('id') id: string, @Body() dto: RemovePartsDto, @CurrentUser() user: ScopedUser) {
    return this.parts.remove(id, dto.ids, user);
  }

  @Post(':id/parts/stock')
  moveStock(@Param('id') id: string, @Body() dto: MoveProjectStockDto, @CurrentUser() user: ScopedUser) {
    return this.parts.move(id, dto, user);
  }

  @Post(':id/parts/buy')
  buyMissing(@Param('id') id: string, @CurrentUser() user: ScopedUser) {
    return this.parts.buyMissing(id, user);
  }

  @Patch(':id/parts/:partId')
  changePart(@Param('id') id: string, @Param('partId') partId: string, @Body() dto: ChangePartDto, @CurrentUser() user: ScopedUser) {
    return this.parts.change(id, partId, dto, user);
  }

  @Post(':id/tasks')
  addTask(@Param('id') id: string, @Body() dto: SaveTaskDto, @CurrentUser() user: ScopedUser) {
    return this.projects.addTask(id, dto, user);
  }

  @Patch(':id/tasks/:taskId')
  updateTask(@Param('id') id: string, @Param('taskId') taskId: string, @Body() dto: UpdateTaskDto, @CurrentUser() user: ScopedUser) {
    return this.projects.updateTask(id, taskId, dto, user);
  }

  @Delete(':id/tasks/:taskId')
  removeTask(@Param('id') id: string, @Param('taskId') taskId: string, @CurrentUser() user: ScopedUser) {
    return this.projects.removeTask(id, taskId, user);
  }
}
