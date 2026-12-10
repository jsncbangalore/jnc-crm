import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ScopedUser } from '../auth/scoping.service';
import { requireTenantId } from '../common/tenant.util';
import { PostingService } from '../ledger/posting.service';
import { PaymentsService } from '../payments/payments.service';

export const COURIER_GST_RATES = [0, 5, 12, 18];

export interface CourierChargeInput {
  courierSupplierId?: string | null;
  courierCharge?: number | null;
  courierGstRate?: number | null;
  chargePaidNow?: boolean;
  chargePaymentMethod?: string;
  chargeReference?: string;
}

export interface CourierBillInput {
  supplierId: string;
  invoiceNumber: string;
  invoiceDate?: string;
  shipmentIds: string[];
  /** What the courier's invoice actually says (incl. GST). Defaults to the sum of the shipment charges. */
  grandTotal?: number;
  gstRate?: number;
  notes?: string;
}

const round2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

/**
 * Courier / transport charges paid for outgoing shipments.
 *
 * Each charge is a freight expense owed to the courier company (a supplier). It becomes a purchase bill of
 * type 'freight', which posts to the supplier's ledger like any other bill but never touches stock.
 * Paid on the spot -> one bill per shipment plus a supplier payment.
 * Monthly courier invoice -> charges wait unbilled until they are ticked into one bill.
 */
@Injectable()
export class CourierChargesService {
  private readonly logger = new Logger(CourierChargesService.name);

  constructor(
    private prisma: PrismaService,
    private postingService: PostingService,
    private paymentsService: PaymentsService,
  ) {}

  /** Checks the charge fields and returns the supplier id to store (creating the courier as a supplier if needed). */
  async resolveCharge(input: CourierChargeInput, courierName: string, user: ScopedUser) {
    const tenantId = requireTenantId(user);
    const charge = input.courierCharge == null || input.courierCharge === ('' as any) ? null : round2(Number(input.courierCharge));
    if (charge == null || charge === 0) {
      return { courierCharge: null, courierGstRate: null, courierSupplierId: input.courierSupplierId || null };
    }
    if (!Number.isFinite(charge) || charge < 0) throw new BadRequestException('Courier charge must be a positive amount.');
    if (charge > 1000000) throw new BadRequestException('Courier charge looks too large (over ₹10,00,000).');
    const gstRate = input.courierGstRate == null ? 18 : Number(input.courierGstRate);
    if (!COURIER_GST_RATES.includes(gstRate)) throw new BadRequestException('Courier GST must be 0, 5, 12 or 18%.');

    let supplierId = input.courierSupplierId || null;
    if (supplierId) {
      const sup = await this.prisma.supplier.findFirst({ where: { id: supplierId, tenantId, deletedAt: null } });
      if (!sup) throw new BadRequestException('The courier account (supplier) was not found.');
    } else {
      const name = (courierName || '').trim();
      if (!name) throw new BadRequestException('Choose the courier account to pay.');
      const existing = await this.prisma.supplier.findFirst({
        where: { tenantId, deletedAt: null, name: { equals: name, mode: 'insensitive' } },
      });
      supplierId = existing?.id
        || (await this.prisma.supplier.create({
          data: { tenantId, name, notes: 'Courier / transport company (added from a shipment)', createdById: user.id || null },
        })).id;
    }
    return { courierCharge: charge, courierGstRate: gstRate, courierSupplierId: supplierId };
  }

  /** After a shipment is saved: when the charge was paid on the spot, bill it and record the payment. */
  async afterShipmentSaved(shipmentId: string, input: CourierChargeInput, user: ScopedUser) {
    if (!input.chargePaidNow) return { billed: false };
    const tenantId = requireTenantId(user);
    const shipment = await this.prisma.shipment.findFirst({ where: { id: shipmentId, tenantId } });
    if (!shipment?.courierCharge || !shipment.courierSupplierId || shipment.courierBillId) return { billed: false };

    const ref = (input.chargeReference || '').trim();
    const bill = await this.createCourierBill(
      {
        supplierId: shipment.courierSupplierId,
        invoiceNumber: ref ? `${ref}` : `FRT-${shipment.shipmentNumber}`,
        shipmentIds: [shipment.id],
        gstRate: shipment.courierGstRate ?? 18,
        notes: 'Courier charge paid when the shipment was sent',
      },
      user,
    );
    try {
      await this.paymentsService.record(
        {
          partyType: 'supplier',
          supplierId: shipment.courierSupplierId,
          amount: bill.grandTotal,
          paymentMethod: input.chargePaymentMethod || 'Cash',
          reference: ref || undefined,
          notes: `Courier charge for shipment ${shipment.shipmentNumber}`,
          allocations: [{ billId: bill.id, amount: bill.grandTotal }],
          confirmDuplicate: true,
        },
        user,
      );
      return { billed: true, paid: true, billId: bill.id };
    } catch (e: any) {
      this.logger.warn(`Courier charge payment for ${shipment.shipmentNumber} failed: ${e?.message}`);
      return { billed: true, paid: false, billId: bill.id, warning: `Courier bill saved, but the payment was not recorded: ${e?.message || e}` };
    }
  }

  /** Shipments with a courier charge that no bill covers yet, for one courier (or all). */
  async listUnbilled(user: ScopedUser, supplierId?: string) {
    const tenantId = requireTenantId(user);
    const rows = await this.prisma.shipment.findMany({
      where: {
        tenantId,
        courierBillId: null,
        courierCharge: { gt: 0 },
        ...(supplierId ? { courierSupplierId: supplierId } : { courierSupplierId: { not: null } }),
      },
      include: {
        order: { select: { orderNumber: true, customerName: true } },
        courierSupplier: { select: { id: true, name: true } },
      },
      orderBy: { dispatchedAt: 'asc' },
    });
    return rows.map((s) => ({
      id: s.id,
      shipmentNumber: s.shipmentNumber,
      trackingNumber: s.trackingNumber,
      courierName: s.courierName,
      dispatchedAt: s.dispatchedAt,
      orderNumber: s.order?.orderNumber,
      customerName: s.order?.customerName,
      courierCharge: s.courierCharge,
      courierGstRate: s.courierGstRate,
      supplierId: s.courierSupplierId,
      supplierName: s.courierSupplier?.name,
    }));
  }

  /** One freight bill covering the ticked shipments; posts to the courier's ledger. */
  async createCourierBill(input: CourierBillInput, user: ScopedUser) {
    const tenantId = requireTenantId(user);
    const invoiceNumber = (input.invoiceNumber || '').trim();
    if (!invoiceNumber) throw new BadRequestException('Enter the courier invoice number.');
    if (!Array.isArray(input.shipmentIds) || input.shipmentIds.length === 0) {
      throw new BadRequestException('Tick at least one shipment.');
    }
    const supplier = await this.prisma.supplier.findFirst({ where: { id: input.supplierId, tenantId, deletedAt: null } });
    if (!supplier) throw new NotFoundException('Courier account (supplier) not found.');

    const dup = await this.prisma.purchaseBill.findFirst({
      where: { tenantId, supplierId: supplier.id, deletedAt: null, invoiceNumber: { equals: invoiceNumber, mode: 'insensitive' } },
    });
    if (dup) throw new BadRequestException(`Bill ${invoiceNumber} from ${supplier.name} is already entered.`);

    const tenant = await this.prisma.tenant.findUnique({ where: { id: tenantId }, select: { gstin: true } });
    const ownState = (tenant?.gstin || '').trim().slice(0, 2);
    const supState = (supplier.gstin || '').trim().slice(0, 2);
    const interState = Boolean(ownState && supState && ownState !== supState);

    return this.prisma.$transaction(async (tx) => {
      const shipments = await tx.shipment.findMany({
        where: { id: { in: input.shipmentIds }, tenantId },
        include: { order: { select: { orderNumber: true, customerName: true } } },
      });
      if (shipments.length !== new Set(input.shipmentIds).size) throw new BadRequestException('Some shipments were not found.');
      for (const s of shipments) {
        if (s.courierBillId) throw new BadRequestException(`Shipment ${s.shipmentNumber} is already on a courier bill.`);
        if (s.courierSupplierId && s.courierSupplierId !== supplier.id) {
          throw new BadRequestException(`Shipment ${s.shipmentNumber} was sent with a different courier.`);
        }
        if (!(Number(s.courierCharge) > 0)) throw new BadRequestException(`Shipment ${s.shipmentNumber} has no courier charge.`);
      }

      const gstRate = input.gstRate == null ? Number(shipments[0].courierGstRate ?? 18) : Number(input.gstRate);
      if (!COURIER_GST_RATES.includes(gstRate)) throw new BadRequestException('Courier GST must be 0, 5, 12 or 18%.');
      const chargesTotal = round2(shipments.reduce((t, s) => t + Number(s.courierCharge || 0), 0));
      const grandTotal = input.grandTotal == null || (input.grandTotal as any) === '' ? chargesTotal : round2(Number(input.grandTotal));
      if (!(grandTotal > 0)) throw new BadRequestException('Bill total must be more than zero.');
      const subtotal = round2(grandTotal / (1 + gstRate / 100));
      const totalTax = round2(grandTotal - subtotal);
      const half = round2(totalTax / 2);
      const diff = round2(grandTotal - chargesTotal);

      const items = shipments.map((s) => {
        const total = round2(Number(s.courierCharge));
        const base = round2(total / (1 + gstRate / 100));
        return {
          kind: 'freight',
          name: `Courier charge - ${s.shipmentNumber} (${s.courierName} ${s.trackingNumber})`,
          shipmentId: s.id,
          orderNumber: s.order?.orderNumber || null,
          customerName: s.order?.customerName || null,
          quantity: 1,
          unit: 'Shipment',
          unitPrice: base,
          taxRate: gstRate,
          subtotal: base,
          taxAmount: round2(total - base),
          total,
        };
      });

      const billDate = input.invoiceDate ? new Date(input.invoiceDate) : new Date();
      if (Number.isNaN(billDate.getTime())) throw new BadRequestException('Invalid bill date.');
      const bill = await tx.purchaseBill.create({
        data: {
          tenantId,
          invoiceNumber,
          vendorName: supplier.name,
          vendorGstin: supplier.gstin || null,
          vendorAddress: supplier.address || null,
          supplierId: supplier.id,
          invoiceDate: billDate.toISOString().slice(0, 10),
          invoiceDateReal: billDate,
          billType: 'freight',
          project: 'Freight / Courier',
          items: items as any,
          subtotal,
          taxRate: gstRate,
          cgst: interState ? 0 : half,
          sgst: interState ? 0 : round2(totalTax - half),
          igst: interState ? totalTax : 0,
          totalTax,
          grandTotal,
          paymentStatus: 'unpaid',
          notes:
            [input.notes?.trim(), diff !== 0 ? `Courier invoice differs from recorded charges by Rs. ${diff.toFixed(2)}` : '']
              .filter(Boolean)
              .join(' | ') || null,
          createdById: user.id || null,
        },
      });
      await tx.shipment.updateMany({
        where: { id: { in: shipments.map((s) => s.id) }, tenantId },
        data: { courierBillId: bill.id, courierSupplierId: supplier.id },
      });
      await this.postingService.postPurchaseBill(bill, user, tx);
      return bill;
    });
  }
}
