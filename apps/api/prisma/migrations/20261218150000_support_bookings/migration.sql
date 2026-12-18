-- AlterTable
ALTER TABLE "Feedback" ADD COLUMN     "helperAsked" TEXT,
ADD COLUMN     "urgent" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "SupportBooking" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "userId" TEXT,
    "userName" TEXT NOT NULL,
    "userEmail" TEXT,
    "phone" TEXT,
    "way" TEXT NOT NULL,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "problem" TEXT NOT NULL,
    "feedbackId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'booked',
    "link" TEXT,
    "teamNote" TEXT,
    "cancelledBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SupportBooking_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SupportBooking_startsAt_status_idx" ON "SupportBooking"("startsAt", "status");

-- CreateIndex
CREATE INDEX "SupportBooking_userId_startsAt_idx" ON "SupportBooking"("userId", "startsAt");

-- CreateIndex
CREATE INDEX "SupportBooking_tenantId_idx" ON "SupportBooking"("tenantId");

-- AddForeignKey
ALTER TABLE "SupportBooking" ADD CONSTRAINT "SupportBooking_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
