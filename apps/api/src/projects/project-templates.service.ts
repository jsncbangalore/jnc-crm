import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ScopedUser } from '../auth/scoping.service';
import { requireTenantId } from '../common/tenant.util';
import { addPartLines } from './project-parts.util';
import { READY_TEMPLATES, TemplatePart, TemplateTask } from './project-templates';
import { ADDERS, EDITORS, ProjectsService, hasRole } from './projects.service';
import { CreateProjectDto, SaveTemplateDto } from './projects.dto';

const TX = { timeout: 30000, maxWait: 10000 };
const DAY = 86400000;
const indianDay = (d: Date) => new Date(d.getTime() + 5.5 * 3600000).toISOString().slice(0, 10);
const addDays = (day: string, n: number) => new Date(Date.parse(day) + n * DAY).toISOString().slice(0, 10);

interface Content {
  name: string;
  type: string | null;
  tasks: TemplateTask[];
  parts: TemplatePart[];
}

@Injectable()
export class ProjectTemplatesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly projects: ProjectsService,
  ) {}

  private async liveItems(tenantId: string, parts: TemplatePart[]) {
    const ids = [...new Set(parts.map((p) => p.skuId))];
    const skus = await this.prisma.sku.findMany({ where: { id: { in: ids }, tenantId, deletedAt: null }, select: { id: true } });
    return new Set(skus.map((s) => s.id));
  }

  async list(user: ScopedUser) {
    const tenantId = requireTenantId(user);
    const own = (await this.prisma.projectTemplate.findMany({ where: { tenantId }, orderBy: { name: 'asc' } })).map((t) => ({
      ...t,
      tasks: t.tasks as any as TemplateTask[],
      parts: t.parts as any as TemplatePart[],
    }));
    const live = await this.liveItems(tenantId, own.flatMap((t) => t.parts));
    return {
      templates: [
        ...own.map((t) => ({ id: t.id, name: t.name, type: t.type, own: true, tasks: t.tasks.map((x) => x.title), parts: t.parts.filter((p) => live.has(p.skuId)).length })),
        ...READY_TEMPLATES.map((t) => ({ id: t.id, name: t.name, type: t.type, own: false, tasks: t.tasks.map((x) => x.title), parts: 0 })),
      ],
      canEdit: hasRole(user, EDITORS),
    };
  }

  private async content(id: string, tenantId: string): Promise<Content> {
    const ready = READY_TEMPLATES.find((t) => t.id === id);
    if (ready) return { ...ready, parts: [] };
    const own = await this.prisma.projectTemplate.findFirst({ where: { id, tenantId } });
    if (!own) throw new BadRequestException('This template is no longer there. Choose another one.');
    return { name: own.name, type: own.type, tasks: own.tasks as any, parts: own.parts as any };
  }

  async createProject({ templateId, ...dto }: CreateProjectDto, user: ScopedUser) {
    const template = templateId ? await this.content(templateId, requireTenantId(user)) : null;
    const project = await this.projects.create({ ...dto, type: dto.type || template?.type || null }, user);
    if (template) await this.fill(project, template, user);
    return project;
  }

  /** Adds a template's tasks and components to a project that is already there. */
  async apply(id: string, templateId: string, user: ScopedUser) {
    const project = await this.projects.find(id, user);
    if (!hasRole(user, ADDERS)) throw new ForbiddenException('Only administrators, project managers and store managers can use templates.');
    this.projects.open(project);
    return this.fill(project, await this.content(templateId, project.tenantId), user);
  }

  private async fill(project: { id: string; tenantId: string; name: string; startDate: string | null }, template: Content, user: ScopedUser) {
    const start = project.startDate || indianDay(new Date());
    const live = await this.liveItems(project.tenantId, template.parts);
    const parts = template.parts.filter((p) => live.has(p.skuId));
    const now = Date.now();
    await this.prisma.$transaction(async (tx: any) => {
      await tx.projectTask.createMany({
        data: template.tasks.map((t, n) => ({
          projectId: project.id,
          title: t.title,
          notes: t.notes || null,
          createdById: user.id,
          createdAt: new Date(now + n), // keeps the order
          dueDate: t.day == null ? null : addDays(start, t.day),
        })),
      });
      if (parts.length) await addPartLines(tx, project.id, parts);
    }, TX);
    await this.projects.log(user, 'PROJECT_TEMPLATE_USED', project.id, { name: project.name, template: template.name });
    return { tasks: template.tasks.length, parts: parts.length, skipped: template.parts.length - parts.length };
  }

  /** A template from a project, or one written by hand. */
  async save(dto: SaveTemplateDto, user: ScopedUser) {
    if (!hasRole(user, EDITORS)) throw new ForbiddenException('Only administrators and project managers can save templates.');
    const tenantId = requireTenantId(user);
    if (!dto.projectId && !dto.tasks?.length) throw new BadRequestException('Add at least one task.');
    const { logId, ...data } = dto.projectId
      ? await this.fromProject(dto.projectId, user)
      : { logId: null, type: dto.type || null, tasks: dto.tasks!.map((t) => ({ title: t.title.trim(), notes: null, day: t.day ?? null })), parts: [] };
    const row = { ...data, createdByName: (user as any).name || user.employeeCode || null };
    const name = dto.name.trim();
    const all = await this.prisma.projectTemplate.findMany({ where: { tenantId }, select: { id: true, name: true } });
    const same = all.find((t) => t.name.toLowerCase() === name.toLowerCase());
    if (same && !dto.replace) throw new BadRequestException(`A template named "${same.name}" already exists. Choose another name${dto.projectId ? ', or tick "Replace the old one"' : ''}.`);
    const saved = same
      ? await this.prisma.projectTemplate.update({ where: { id: same.id }, data: { ...row, name } })
      : await this.prisma.projectTemplate.create({ data: { ...row, name, tenantId } });
    await this.projects.log(user, 'PROJECT_TEMPLATE_SAVED', logId || saved.id, { template: name });
    return { id: saved.id, name, tasks: data.tasks.length, parts: data.parts.length };
  }

  /** A project's tasks and components. People, customers and stock are not kept. */
  private async fromProject(projectId: string, user: ScopedUser) {
    const project = await this.projects.find(projectId, user);
    const [tasks, parts] = await Promise.all([
      this.prisma.projectTask.findMany({ where: { projectId: project.id }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] }),
      this.prisma.projectPart.findMany({ where: { projectId: project.id, sku: { deletedAt: null } }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] }),
    ]);
    if (!tasks.length && !parts.length) throw new BadRequestException('This project has no tasks and no components to keep.');
    const start = Date.parse(project.startDate || indianDay(project.createdAt));
    return {
      logId: project.id as string | null,
      type: project.type,
      tasks: tasks.map((t) => ({ title: t.title, notes: t.notes, day: t.dueDate ? Math.max(0, Math.round((Date.parse(t.dueDate) - start) / DAY)) : null })),
      parts: parts.map((p) => ({ skuId: p.skuId, groupName: p.groupName, quantity: p.quantity })),
    };
  }

  async remove(id: string, user: ScopedUser) {
    if (!hasRole(user, EDITORS)) throw new ForbiddenException('Only administrators and project managers can delete templates.');
    const { count } = await this.prisma.projectTemplate.deleteMany({ where: { id, tenantId: requireTenantId(user) } });
    if (!count) throw new NotFoundException('This template is no longer there.');
    return { success: true };
  }
}
