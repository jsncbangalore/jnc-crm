-- AlterTable
ALTER TABLE "Invoice" ADD COLUMN "convertedFromId" TEXT;

-- AlterTable
ALTER TABLE "InvoiceLine" ADD COLUMN "sourceKey" TEXT;

-- CreateIndex
CREATE INDEX "Invoice_convertedFromId_idx" ON "Invoice"("convertedFromId");

-- AddForeignKey
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_convertedFromId_fkey" FOREIGN KEY ("convertedFromId") REFERENCES "Invoice"("id") ON DELETE SET NULL ON UPDATE CASCADE;
