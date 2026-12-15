-- AlterTable
ALTER TABLE "Tenant" ADD COLUMN "inventoryMode" TEXT NOT NULL DEFAULT 'full';

-- AlterTable
ALTER TABLE "Sku" ADD COLUMN "location" TEXT;
