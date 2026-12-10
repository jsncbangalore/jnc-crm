-- AlterTable
ALTER TABLE "PurchaseBill" ADD COLUMN     "billType" TEXT NOT NULL DEFAULT 'stock';

-- AlterTable
ALTER TABLE "Shipment" ADD COLUMN     "courierBillId" TEXT,
ADD COLUMN     "courierCharge" DOUBLE PRECISION,
ADD COLUMN     "courierGstRate" DOUBLE PRECISION,
ADD COLUMN     "courierSupplierId" TEXT,
ADD COLUMN     "invoiceId" TEXT;

-- CreateIndex
CREATE INDEX "Shipment_courierSupplierId_courierBillId_idx" ON "Shipment"("courierSupplierId", "courierBillId");

-- AddForeignKey
ALTER TABLE "Shipment" ADD CONSTRAINT "Shipment_courierSupplierId_fkey" FOREIGN KEY ("courierSupplierId") REFERENCES "Supplier"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Shipment" ADD CONSTRAINT "Shipment_courierBillId_fkey" FOREIGN KEY ("courierBillId") REFERENCES "PurchaseBill"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Shipment" ADD CONSTRAINT "Shipment_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE SET NULL ON UPDATE CASCADE;

