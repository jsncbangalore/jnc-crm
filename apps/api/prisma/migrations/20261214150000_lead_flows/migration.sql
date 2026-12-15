-- CreateTable
CREATE TABLE "LeadFlow" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "isOn" BOOLEAN NOT NULL DEFAULT false,
    "event" TEXT NOT NULL,
    "sources" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "status" TEXT NOT NULL DEFAULT '',
    "steps" JSONB NOT NULL,
    "stopWhenClosed" BOOLEAN NOT NULL DEFAULT true,
    "turnedOnAt" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "LeadFlow_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeadFlowRun" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "flowId" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "steps" JSONB NOT NULL,
    "at" INTEGER NOT NULL DEFAULT 0,
    "state" TEXT NOT NULL DEFAULT 'running',
    "nextAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "claimedAt" TIMESTAMP(3),
    "reason" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "LeadFlowRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeadFlowLog" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "stepId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "result" TEXT NOT NULL,
    "detail" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LeadFlowLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "LeadFlow_tenantId_isOn_idx" ON "LeadFlow"("tenantId", "isOn");

-- CreateIndex
CREATE INDEX "LeadFlowRun_state_nextAt_idx" ON "LeadFlowRun"("state", "nextAt");

-- CreateIndex
CREATE INDEX "LeadFlowRun_leadId_idx" ON "LeadFlowRun"("leadId");

-- CreateIndex
CREATE UNIQUE INDEX "LeadFlowRun_flowId_leadId_key" ON "LeadFlowRun"("flowId", "leadId");

-- CreateIndex
CREATE INDEX "LeadFlowLog_runId_idx" ON "LeadFlowLog"("runId");

-- CreateIndex
CREATE INDEX "LeadFlowLog_tenantId_type_createdAt_idx" ON "LeadFlowLog"("tenantId", "type", "createdAt");

-- AddForeignKey
ALTER TABLE "LeadFlow" ADD CONSTRAINT "LeadFlow_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeadFlowRun" ADD CONSTRAINT "LeadFlowRun_flowId_fkey" FOREIGN KEY ("flowId") REFERENCES "LeadFlow"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeadFlowRun" ADD CONSTRAINT "LeadFlowRun_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeadFlowLog" ADD CONSTRAINT "LeadFlowLog_runId_fkey" FOREIGN KEY ("runId") REFERENCES "LeadFlowRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;
