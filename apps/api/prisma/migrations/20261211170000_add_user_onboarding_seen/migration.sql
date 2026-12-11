-- AlterTable
ALTER TABLE "User" ADD COLUMN     "onboardingSeenAt" TIMESTAMP(3);

-- Users who were already using the app do not get the welcome note.
-- Users of self sign-up (trial) companies still see it at their next sign-in.
UPDATE "User" SET "onboardingSeenAt" = CURRENT_TIMESTAMP
WHERE "tenantId" IS NULL
   OR "tenantId" NOT IN (SELECT "id" FROM "Tenant" WHERE "signupSource" = 'self_signup');
