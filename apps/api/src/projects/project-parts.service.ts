import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ScopedUser } from '../auth/scoping.service';
import { getEffectivePermissionsForUser } from '../auth/effective-page-access';
import { canAccessPage } from '../common/roles-permissions';
import { requireTenantId } from '../common/tenant.util';
import { ItemsService } from '../inventory/items.service';
import { StockService, roundQty } from '../inventory/stock.service';
import { RETURNED, pair, spread, stockFigures, usedByProject } from '../inventory/stock-figures.util';
import { ADDERS, ProjectsService, hasRole } from './projects.service';
import { PartLine, addPartLines } from './project-parts.util';
import { AddPartsDto, AddProductDto, ChangePartDto, MoveProjectStockDto } from './projects.dto';

const TX = { timeout: 30000, maxWait: 10000 };
const item = { select: { id: true, skuCode: true, name: true, unit: true, isService: true, deletedAt: true } } as const;

/** The parts list of a project, next to what stock says. */
@Injectable()
export class ProjectPartsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly projects: ProjectsService,
    private readonly items: ItemsService,
    private readonly stock: StockService,
  ) {}

  private async rights(user: ScopedUser) {
    const access = await getEffectivePermissionsForUser(this.prisma, user as any);
    const edit = hasRole(user, ADDERS) && canAccessPage(access, 'daily_activities', 'create_edit');
    return { edit, seeStock: canAccessPage(access, 'inventory', 'view'), moveStock: edit && canAccessPage(access, 'inventory', 'create_edit') };
  }

  private async openForChange(id: string, user: ScopedUser, stock = false) {
    const project = await this.projects.find(id, user);
    const can = await this.rights(user);
    if (!can.edit) throw new ForbiddenException('Only administrators, project managers and store managers can change the components.');
    if (stock && !can.moveStock) throw new ForbiddenException('You need access to the Inventory page to move stock.');
    this.projects.open(project);
    return project;
  }

  async rows(project: { id: string; tenantId: string; name: string }) {
    const parts = await this.prisma.projectPart.findMany({
      where: { projectId: project.id },
      include: { sku: item },
      orderBy: [{ groupName: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
    });
    const ids = [...new Set(parts.map((p) => p.skuId))];
    const [fig, use, buying] = await Promise.all([
      stockFigures(this.prisma, project.tenantId, ids),
      usedByProject(this.prisma, project.tenantId, [project]),
      this.prisma.buyListItem.findMany({ where: { tenantId: project.tenantId, project: project.name, skuId: { in: ids } }, select: { skuId: true, quantity: true } }),
    ]);
    const filled = new Map<string, ReturnType<typeof spread>[number]>();
    for (const id of ids) {
      const mine = parts.filter((p) => p.skuId === id);
      const have = { used: use.used.get(pair(id, project.name)) || 0, held: fig.held(id, project.name), free: fig.free(id) };
      spread(mine.map((p) => p.quantity), have).forEach((f, n) => filled.set(mine[n].id, f));
    }
    return parts.map((p) => {
      const goods = !p.sku.isService;
      const f = filled.get(p.id)!;
      return {
        id: p.id,
        skuId: p.skuId,
        skuCode: p.sku.skuCode,
        name: p.sku.name,
        unit: p.sku.unit || 'Nos',
        isService: p.sku.isService,
        deleted: Boolean(p.sku.deletedAt),
        group: p.groupName,
        note: p.note,
        needed: p.quantity,
        held: goods ? f.held : null,
        used: goods ? f.used : null,
        free: goods ? fig.free(p.skuId) : null,
        toSetAside: goods ? f.toSetAside : null,
        missing: goods ? f.missing : null,
        // For the whole item, not only this line: the most that can be given back or returned
        marked: goods ? fig.marked(p.skuId, project.name) : null,
        returnable: goods ? Math.max(0, use.issued.get(pair(p.skuId, project.name)) || 0) : null,
        buying: buying.find((b) => b.skuId === p.skuId)?.quantity || 0,
      };
    });
  }

  /** Goods set aside or used for the project that are not on its list */
  private async notListed(project: { id: string; tenantId: string; name: string }) {
    const { tenantId, name } = project;
    const [listed, use, marks, orders] = await Promise.all([
      this.prisma.projectPart.findMany({ where: { projectId: project.id }, distinct: ['skuId'], select: { skuId: true } }),
      usedByProject(this.prisma, tenantId, [project]),
      this.prisma.projectStockPosition.findMany({ where: { tenantId, project: { equals: name, mode: 'insensitive' }, deletedAt: null, presentStock: { gt: 0 } }, select: { skuId: true } }),
      this.prisma.order.findMany({ where: { tenantId, deletedAt: null, projectId: project.id, stockApplied: { path: ['state'], equals: 'reserved' } }, select: { stockApplied: true } }),
    ]);
    const ids = new Set<string>(marks.map((m) => m.skuId));
    for (const [key, n] of use.used) if (n > 0) ids.add(key.slice(0, key.indexOf('|')));
    for (const o of orders) for (const e of (o.stockApplied as any)?.effects || []) ids.add(e.skuId);
    for (const l of listed) ids.delete(l.skuId);
    if (!ids.size) return [];
    const [skus, fig] = await Promise.all([
      this.prisma.sku.findMany({ where: { tenantId, id: { in: [...ids] }, isService: false, deletedAt: null }, select: { id: true, skuCode: true, name: true, unit: true }, orderBy: { name: 'asc' } }),
      stockFigures(this.prisma, tenantId, [...ids]),
    ]);
    return skus
      .map((s) => ({ skuId: s.id, skuCode: s.skuCode, name: s.name, unit: s.unit || 'Nos', held: fig.held(s.id, name), used: use.used.get(pair(s.id, name)) || 0 }))
      .filter((s) => s.held > 0 || s.used > 0);
  }

  async list(id: string, user: ScopedUser) {
    const project = await this.projects.find(id, user);
    const [rows, notListed, can] = await Promise.all([this.rows(project), this.notListed(project), this.rights(user)]);
    const closed = Boolean(project.archivedAt);
    return {
      rows: can.seeStock ? rows : rows.map((r) => ({ ...r, free: null, toSetAside: null, missing: null, buying: 0 })),
      notListed,
      can: { edit: can.edit && !closed, seeStock: can.seeStock, moveStock: can.moveStock && !closed },
    };
  }

  /** Items and products to choose from */
  async choices(user: ScopedUser) {
    const tenantId = requireTenantId(user);
    const can = await this.rights(user);
    if (!can.edit && !can.seeStock) throw new ForbiddenException('You cannot see the items.');
    const skus = await this.prisma.sku.findMany({
      where: { tenantId, deletedAt: null },
      select: { id: true, skuCode: true, name: true, unit: true, isService: true, _count: { select: { parts: true } } },
      orderBy: { name: 'asc' },
      take: 10000,
    });
    return skus.map(({ _count, ...s }) => ({ ...s, unit: s.unit || 'Nos', isProduct: _count.parts > 0 }));
  }

  // ─── Change the list ─────────────────────────────────────────────────────

  async add(id: string, dto: AddPartsDto, user: ScopedUser) {
    const project = await this.openForChange(id, user);
    const live = { tenantId: project.tenantId, deletedAt: null };
    const codeOf = (l: { skuCode?: string }) => (l.skuCode || '').trim().toLowerCase();
    const codes = [...new Set(dto.lines.filter((l) => !l.skuId).map(codeOf))];
    const ids = [...new Set(dto.lines.flatMap((l) => (l.skuId ? [l.skuId] : [])))];
    const [byCode, byId] = await Promise.all([
      codes.length ? this.prisma.sku.findMany({ where: { ...live, skuCode: { in: codes, mode: 'insensitive' } }, select: { id: true, skuCode: true } }) : [],
      this.prisma.sku.findMany({ where: { ...live, id: { in: ids } }, select: { id: true } }),
    ]);
    const code = new Map<string, string>();
    for (const s of byCode) code.set(s.skuCode.toLowerCase(), s.id);
    const unknown = codes.filter((c) => !code.has(c));
    if (unknown.length) {
      const some = unknown.slice(0, 10).map((c) => c.toUpperCase() || '(empty)').join(', ');
      throw new BadRequestException(`These item codes are not in the inventory: ${some}${unknown.length > 10 ? ` and ${unknown.length - 10} more` : ''}. Nothing was added.`);
    }
    if (byId.length !== ids.length) throw new BadRequestException('An item was not found. Refresh the page and choose it again.');
    const lines = dto.lines.map((l) => ({ skuId: l.skuId || code.get(codeOf(l))!, groupName: l.group?.trim() || '', quantity: roundQty(l.quantity) }));
    return this.saveLines(project, lines, user, {}, dto.mode);
  }

  private async saveLines(project: any, lines: PartLine[], user: ScopedUser, about: any, mode: 'add' | 'set' = 'add') {
    const count = await this.prisma.$transaction((tx) => addPartLines(tx, project.id, lines, mode), TX);
    await this.projects.log(user, 'PROJECT_COMPONENTS_ADDED', project.id, { name: project.name, count, ...about });
    return { count };
  }

  async addProduct(id: string, dto: AddProductDto, user: ScopedUser) {
    const project = await this.openForChange(id, user);
    const product = await this.prisma.sku.findFirst({
      where: { id: dto.skuId, tenantId: project.tenantId, deletedAt: null },
      include: { parts: { where: { sku: { deletedAt: null } }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] } },
    });
    if (!product?.parts.length) throw new BadRequestException('This product has no parts list.');
    const groupName = dto.group?.trim() || '';
    const lines = product.parts.map((p) => ({ skuId: p.skuId, groupName, quantity: roundQty(p.quantity * dto.quantity) }));
    return this.saveLines(project, lines, user, { product: product.name, quantity: dto.quantity });
  }

  async copy(id: string, fromId: string, user: ScopedUser) {
    const project = await this.openForChange(id, user);
    if (id === fromId) throw new BadRequestException('Choose another project.');
    const from = await this.projects.find(fromId, user);
    const parts = await this.prisma.projectPart.findMany({ where: { projectId: fromId, sku: { deletedAt: null } }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
    if (!parts.length) throw new BadRequestException(`"${from.name}" has no components.`);
    return this.saveLines(project, parts, user, { copiedFrom: from.name });
  }

  async change(id: string, partId: string, dto: ChangePartDto, user: ScopedUser) {
    const project = await this.openForChange(id, user);
    await this.prisma.$transaction(async (tx: any) => {
      await tx.project.update({ where: { id }, data: { updatedAt: new Date() } }); // lock
      const part = await tx.projectPart.findFirst({ where: { id: partId, projectId: id } });
      if (!part) throw new NotFoundException('This component is no longer on the list.');
      const quantity = dto.quantity === undefined ? part.quantity : roundQty(dto.quantity);
      const groupName = dto.group === undefined ? part.groupName : dto.group.trim();
      const others: any[] = await tx.projectPart.findMany({ where: { projectId: id, skuId: part.skuId, id: { not: partId } } });
      const twin = others.find((o) => o.groupName.toLowerCase() === groupName.toLowerCase());
      if (twin) {
        await tx.projectPart.delete({ where: { id: partId } });
        await tx.projectPart.update({ where: { id: twin.id }, data: { quantity: roundQty(twin.quantity + quantity) } });
      } else await tx.projectPart.update({ where: { id: partId }, data: { quantity, groupName } });
    }, TX);
    await this.projects.log(user, 'PROJECT_COMPONENT_CHANGED', id, { name: project.name, partId, ...dto });
    return { success: true };
  }

  async remove(id: string, ids: string[], user: ScopedUser) {
    const project = await this.openForChange(id, user);
    const { count } = await this.prisma.projectPart.deleteMany({ where: { projectId: id, id: { in: ids } } });
    await this.projects.log(user, 'PROJECT_COMPONENTS_REMOVED', id, { name: project.name, count });
    return { count };
  }

  // ─── Stock and buying ────────────────────────────────────────────────────

  /** All lines go through, or none. */
  async move(id: string, dto: MoveProjectStockDto, user: ScopedUser) {
    const project = await this.openForChange(id, user, true);
    const sums = new Map<string, number>();
    for (const l of dto.lines) sums.set(l.skuId, roundQty((sums.get(l.skuId) || 0) + l.quantity));
    const ids = [...sums.keys()].sort(); // the same order every time, so two people cannot block each other
    const known = await this.prisma.projectPart.findMany({ where: { projectId: id, skuId: { in: ids } }, distinct: ['skuId'], select: { skuId: true, sku: item } });
    if (known.length !== ids.length) throw new BadRequestException('An item is no longer on the parts list. Refresh the page.');
    await this.prisma.$transaction(async (tx: any) => {
      for (const skuId of ids) {
        const quantity = sums.get(skuId)!;
        if (dto.action !== 'return') {
          await this.items.apply(tx, { skuId, action: dto.action, quantity, project: project.name, note: dto.note, allowNegativeStock: dto.allowNegativeStock }, user);
          continue;
        }
        await tx.sku.update({ where: { id: skuId }, data: { updatedAt: new Date() } }); // lock before counting
        const { issued } = await usedByProject(tx, project.tenantId, [project], skuId);
        const most = Math.max(0, issued.get(pair(skuId, project.name)) || 0);
        const sku = known.find((k) => k.skuId === skuId)!.sku;
        if (quantity > most) throw new BadRequestException(`Only ${most} ${sku.unit || 'Nos'} of "${sku.name}" were taken out for this project.`);
        await this.stock.move(tx, { tenantId: project.tenantId, skuId, change: quantity, project: project.name, reason: RETURNED, note: dto.note, user });
      }
    }, TX);
    return { count: ids.length };
  }

  /** Everything missing goes on the shared buying list. A higher quantity someone typed there stays. */
  async buyMissing(id: string, user: ScopedUser) {
    const project = await this.openForChange(id, user, true);
    const missing = new Map<string, number>();
    const listed = new Map<string, number>();
    for (const r of await this.rows(project)) {
      if (r.deleted || !r.missing) continue;
      missing.set(r.skuId, roundQty((missing.get(r.skuId) || 0) + r.missing));
      listed.set(r.skuId, r.buying);
    }
    if (!missing.size) throw new BadRequestException('Nothing is missing.');
    const lines = [...missing].map(([skuId, n]) => ({ skuId, project: project.name, quantity: Math.max(n, listed.get(skuId) || 0) }));
    await this.items.addToBuyList({ lines }, user);
    return { count: missing.size };
  }
}
