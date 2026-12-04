-- Daily Activities: typed work rows per person, optionally linked to a project (replaces Excel uploads for new entries)
CREATE TABLE "DailyWorkEntry" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "projectId" TEXT,
    "userId" TEXT NOT NULL,
    "workDate" TEXT NOT NULL,
    "workDone" TEXT NOT NULL,
    "hours" DOUBLE PRECISION NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'done',
    "remarks" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DailyWorkEntry_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "DailyWorkEntry_tenantId_workDate_idx" ON "DailyWorkEntry"("tenantId", "workDate");
CREATE INDEX "DailyWorkEntry_projectId_workDate_idx" ON "DailyWorkEntry"("projectId", "workDate");
CREATE INDEX "DailyWorkEntry_userId_workDate_idx" ON "DailyWorkEntry"("userId", "workDate");

ALTER TABLE "DailyWorkEntry" ADD CONSTRAINT "DailyWorkEntry_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DailyWorkEntry" ADD CONSTRAINT "DailyWorkEntry_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
