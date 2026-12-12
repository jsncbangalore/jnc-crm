-- DropForeignKey
ALTER TABLE "DailyWorkEntry" DROP CONSTRAINT "DailyWorkEntry_projectId_fkey";

-- AlterTable
ALTER TABLE "Invoice" ADD COLUMN     "projectId" TEXT;

-- AlterTable
ALTER TABLE "Lead" ADD COLUMN     "projectId" TEXT;

-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "projectId" TEXT;

-- AlterTable
ALTER TABLE "Project" ADD COLUMN     "archivedAt" TIMESTAMP(3),
ADD COLUMN     "budget" DOUBLE PRECISION,
ADD COLUMN     "customerId" TEXT,
ADD COLUMN     "dueDate" TEXT,
ADD COLUMN     "managerId" TEXT,
ADD COLUMN     "startDate" TEXT,
ADD COLUMN     "type" TEXT;

-- AlterTable
ALTER TABLE "Quotation" ADD COLUMN     "projectId" TEXT;

-- AlterTable
ALTER TABLE "Tenant" ADD COLUMN     "businessTypes" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "hiddenPages" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- CreateTable
CREATE TABLE "ProjectTask" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "notes" TEXT,
    "status" TEXT NOT NULL DEFAULT 'todo',
    "assigneeId" TEXT,
    "dueDate" TEXT,
    "doneAt" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProjectTask_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ProjectTask_projectId_idx" ON "ProjectTask"("projectId");

-- CreateIndex
CREATE INDEX "ProjectTask_assigneeId_idx" ON "ProjectTask"("assigneeId");

-- CreateIndex
CREATE INDEX "Lead_projectId_idx" ON "Lead"("projectId");

-- CreateIndex
CREATE INDEX "Quotation_projectId_idx" ON "Quotation"("projectId");

-- CreateIndex
CREATE INDEX "Order_projectId_idx" ON "Order"("projectId");

-- CreateIndex
CREATE INDEX "Invoice_projectId_idx" ON "Invoice"("projectId");

-- AddForeignKey
ALTER TABLE "Lead" ADD CONSTRAINT "Lead_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Quotation" ADD CONSTRAINT "Quotation_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Order" ADD CONSTRAINT "Order_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Project" ADD CONSTRAINT "Project_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Company"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Project" ADD CONSTRAINT "Project_managerId_fkey" FOREIGN KEY ("managerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectTask" ADD CONSTRAINT "ProjectTask_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectTask" ADD CONSTRAINT "ProjectTask_assigneeId_fkey" FOREIGN KEY ("assigneeId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectTask" ADD CONSTRAINT "ProjectTask_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DailyWorkEntry" ADD CONSTRAINT "DailyWorkEntry_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Every project name typed on stock, bills or the buying list becomes a real project.
-- Names that differ only in capitals or outer spaces are the same project.
CREATE TEMP TABLE _names AS
  SELECT "tenantId", trim(name) AS name FROM (
    SELECT "tenantId", "project" AS name FROM "ProjectStockPosition" WHERE "deletedAt" IS NULL
    UNION ALL SELECT "tenantId", "project" FROM "PurchaseBill" WHERE "deletedAt" IS NULL
    UNION ALL SELECT b."tenantId", e->>'project' FROM "PurchaseBill" b,
      jsonb_array_elements(CASE WHEN jsonb_typeof(b."items") = 'array' THEN b."items" ELSE '[]'::jsonb END) e
      WHERE b."deletedAt" IS NULL AND jsonb_typeof(e) = 'object'
    UNION ALL SELECT "tenantId", "project" FROM "BuyListItem"
    UNION ALL SELECT s."tenantId", m."project" FROM "StockMovement" m JOIN "Sku" s ON s."id" = m."skuId"
  ) x
  WHERE lower(trim(coalesce(name, ''))) NOT IN ('', '-', 'general', 'general inventory', 'general project', 'general stock', 'general catalog', 'several projects')
    AND EXISTS (SELECT 1 FROM "Tenant" t WHERE t."id" = x."tenantId");

INSERT INTO "Project" ("id", "tenantId", "name", "status", "createdAt", "updatedAt")
SELECT md5(random()::text || clock_timestamp()::text || n."tenantId" || n.name)::uuid::text, n."tenantId", n.name, 'active',
  (now() AT TIME ZONE 'UTC'), (now() AT TIME ZONE 'UTC')
FROM (SELECT DISTINCT ON ("tenantId", lower(name)) "tenantId", name FROM _names ORDER BY "tenantId", lower(name), name) n
WHERE NOT EXISTS (SELECT 1 FROM "Project" p WHERE p."tenantId" = n."tenantId" AND lower(trim(p."name")) = lower(n.name));
DROP TABLE _names;

-- One spelling everywhere: the project's own
UPDATE "ProjectStockPosition" x SET "project" = p."name" FROM "Project" p
WHERE p."tenantId" = x."tenantId" AND lower(trim(p."name")) = lower(trim(x."project")) AND x."project" <> p."name"
  AND NOT EXISTS (SELECT 1 FROM "Project" o WHERE o."tenantId" = x."tenantId" AND o."name" = x."project");
UPDATE "StockMovement" x SET "project" = p."name" FROM "Project" p, "Sku" s
WHERE s."id" = x."skuId" AND p."tenantId" = s."tenantId" AND lower(trim(p."name")) = lower(trim(x."project")) AND x."project" <> p."name"
  AND NOT EXISTS (SELECT 1 FROM "Project" o WHERE o."tenantId" = s."tenantId" AND o."name" = x."project");
UPDATE "PurchaseBill" x SET "project" = p."name" FROM "Project" p
WHERE p."tenantId" = x."tenantId" AND lower(trim(p."name")) = lower(trim(x."project")) AND x."project" <> p."name"
  AND NOT EXISTS (SELECT 1 FROM "Project" o WHERE o."tenantId" = x."tenantId" AND o."name" = x."project");
