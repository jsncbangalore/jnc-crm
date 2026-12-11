-- AlterTable
ALTER TABLE "Tenant" ADD COLUMN     "trialEndsAt" TIMESTAMP(3),
ADD COLUMN     "signupSource" TEXT,
ADD COLUMN     "termsAcceptedAt" TIMESTAMP(3);
