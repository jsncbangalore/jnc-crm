-- AlterTable
ALTER TABLE "Tenant" ADD COLUMN     "supportAccessByName" TEXT,
ADD COLUMN     "supportAccessGiven" TIMESTAMP(3),
ADD COLUMN     "supportAccessReason" TEXT,
ADD COLUMN     "supportAccessUntil" TIMESTAMP(3);
