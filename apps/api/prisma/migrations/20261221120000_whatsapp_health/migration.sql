-- AlterTable
ALTER TABLE "WhatsAppAccount" ADD COLUMN     "health" TEXT,
ADD COLUMN     "healthAt" TIMESTAMP(3),
ADD COLUMN     "healthNote" TEXT,
ADD COLUMN     "quality" TEXT,
ADD COLUMN     "repliesOn" BOOLEAN,
ADD COLUMN     "tier" TEXT;


