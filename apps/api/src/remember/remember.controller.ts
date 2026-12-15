import { Controller, Get, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { PageAccess } from '../auth/page-access.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { ScopedUser, ScopingService } from '../auth/scoping.service';
import { getEffectivePermissionsForUser } from '../auth/effective-page-access';
import { canAccessPage } from '../common/roles-permissions';
import { requireTenantId } from '../common/tenant.util';
import { PrismaService } from '../prisma/prisma.service';
import { SavedPaper, couriersFrom, customersFrom, itemsFrom, plainName, textsFrom } from './remember.util';

const RECENT = 2000;
const customer = { customerId: true, customerName: true, customerPhone: true, customerEmail: true, customerGstin: true, customerState: true } as const;

/** What was saved before, so the next form can be filled from it. People only get what their own pages and records show. */
@Controller('remember')
@UseGuards(AuthGuard('jwt'), RolesGuard)
@PageAccess('leads', 'quotations', 'orders', 'invoices', 'shipments')
export class RememberController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scoping: ScopingService,
  ) {}

  @Get()
  async all(@CurrentUser() user: ScopedUser) {
    const tenantId = requireTenantId(user);
    const access = await getEffectivePermissionsForUser(this.prisma, user as any);
    const scope = (page: string, get: () => any) => {
      if (!canAccessPage(access, page, 'view')) return null;
      try {
        return get();
      } catch {
        return null; // this role does not see these records
      }
    };
    const s = {
      invoices: scope('invoices', () => this.scoping.getInvoiceScope(user)),
      quotations: scope('quotations', () => this.scoping.getQuotationScope(user)),
      orders: scope('orders', () => this.scoping.getOrderScope(user)),
      leads: scope('leads', () => this.scoping.getLeadScope(user)),
    };
    const newest = { orderBy: { createdAt: 'desc' as const }, take: RECENT };
    const [invoices, quotations, orders, leads, lines, shipments, companies, skus] = await Promise.all([
      s.invoices
        ? this.prisma.invoice.findMany({ where: { AND: [s.invoices, { isVoided: false }] }, select: { ...customer, docType: true, companyId: true, billingAddress: true, deliveryAddress: true, paymentTerms: true, createdAt: true }, ...newest })
        : [],
      s.quotations
        ? this.prisma.quotation.findMany({ where: { AND: [s.quotations, { deletedAt: null }] }, select: { ...customer, customerAddress: true, shippingAddress: true, terms: true, createdAt: true }, ...newest })
        : [],
      s.orders ? this.prisma.order.findMany({ where: { AND: [s.orders, { deletedAt: null }] }, select: { ...customer, customerAddress: true, shippingAddress: true, createdAt: true }, ...newest }) : [],
      s.leads
        ? this.prisma.lead.findMany({ where: { AND: [s.leads, { deletedAt: null }] }, select: { companyId: true, customerName: true, customerPhone: true, customerEmail: true, city: true, state: true, company: { select: { name: true } }, createdAt: true }, ...newest })
        : [],
      s.invoices
        ? this.prisma.invoiceLine.findMany({
            where: { skuId: null, unitPrice: { gt: 0 }, invoice: { AND: [s.invoices, { isVoided: false, docType: { not: 'purchase_order' } }] } },
            select: { description: true, hsnCode: true, unit: true, unitPrice: true, taxRate: true },
            orderBy: { invoice: { createdAt: 'desc' } },
            take: RECENT,
          })
        : [],
      canAccessPage(access, 'shipments', 'view')
        ? this.prisma.shipment.findMany({ where: { tenantId }, select: { courierName: true, trackingNumber: true, trackingUrl: true }, ...newest })
        : [],
      this.prisma.company.findMany({ where: { tenantId }, select: { id: true, name: true, deletedAt: true } }),
      this.prisma.sku.findMany({ where: { tenantId, deletedAt: null }, select: { name: true } }),
    ]);

    const base = (r: any): SavedPaper => ({ at: r.createdAt, customerId: r.customerId || r.companyId, name: r.customerName, phone: r.customerPhone, email: r.customerEmail, gstin: r.customerGstin, state: r.customerState });
    const invoicePaper = (r: any): SavedPaper => ({ ...base(r), billingAddress: r.billingAddress, deliveryAddress: r.deliveryAddress, paymentTerms: r.paymentTerms });
    const known = companies.map((c) => ({ id: c.id, name: c.name, deleted: Boolean(c.deletedAt) }));
    const sales = invoices.filter((i) => i.docType !== 'purchase_order');
    return {
      customers: customersFrom(
        [
          // A delivery challan always says "Immediately": that is not what was agreed with the customer
          ...sales.map((r) => (r.docType === 'delivery_challan' || r.docType === 'credit_note' ? { ...invoicePaper(r), paymentTerms: null } : invoicePaper(r))),
          ...quotations.map((r) => ({ ...base(r), billingAddress: r.customerAddress, deliveryAddress: r.shippingAddress, terms: r.terms })),
          ...orders.map((r) => ({ ...base(r), billingAddress: r.customerAddress, deliveryAddress: r.shippingAddress })),
          ...leads.map((r) => ({ at: r.createdAt, customerId: null, name: r.customerName, company: r.company?.name, phone: r.customerPhone, email: r.customerEmail, city: r.city, state: r.state })),
        ],
        known,
      ),
      /** On purchase orders the "customer" is the supplier */
      vendors: customersFrom(invoices.filter((i) => i.docType === 'purchase_order').map((r) => ({ ...invoicePaper(r), customerId: null })), []),
      items: itemsFrom(lines, new Set(skus.map((x) => plainName(x.name)))),
      couriers: couriersFrom(shipments),
      units: textsFrom(lines.map((l) => l.unit), 50),
      terms: textsFrom(quotations.map((q) => q.terms)),
    };
  }
}
