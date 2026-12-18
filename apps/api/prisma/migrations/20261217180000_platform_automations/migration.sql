-- CreateTable
CREATE TABLE "PlatformAutomation" (
    "key" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "settings" TEXT,
    "updatedById" TEXT,
    "updatedByName" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlatformAutomation_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "PlatformAutomationSend" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "dedupeKey" TEXT NOT NULL,
    "tenantId" TEXT,
    "to" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PlatformAutomationSend_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PlatformAutomationSend_dedupeKey_key" ON "PlatformAutomationSend"("dedupeKey");

-- CreateIndex
CREATE INDEX "PlatformAutomationSend_key_createdAt_idx" ON "PlatformAutomationSend"("key", "createdAt");
