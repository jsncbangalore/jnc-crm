-- CreateTable
CREATE TABLE "SkuPart" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "skuId" TEXT NOT NULL,
    "quantity" DOUBLE PRECISION NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SkuPart_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectPart" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "skuId" TEXT NOT NULL,
    "groupName" TEXT NOT NULL DEFAULT '',
    "quantity" DOUBLE PRECISION NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProjectPart_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectTemplate" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" TEXT,
    "tasks" JSONB NOT NULL DEFAULT '[]',
    "parts" JSONB NOT NULL DEFAULT '[]',
    "createdByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProjectTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SkuPart_skuId_idx" ON "SkuPart"("skuId");

-- CreateIndex
CREATE UNIQUE INDEX "SkuPart_productId_skuId_key" ON "SkuPart"("productId", "skuId");

-- CreateIndex
CREATE INDEX "ProjectPart_skuId_idx" ON "ProjectPart"("skuId");

-- CreateIndex
CREATE UNIQUE INDEX "ProjectPart_projectId_skuId_groupName_key" ON "ProjectPart"("projectId", "skuId", "groupName");

-- CreateIndex
CREATE UNIQUE INDEX "ProjectTemplate_tenantId_name_key" ON "ProjectTemplate"("tenantId", "name");

-- AddForeignKey
ALTER TABLE "SkuPart" ADD CONSTRAINT "SkuPart_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Sku"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SkuPart" ADD CONSTRAINT "SkuPart_skuId_fkey" FOREIGN KEY ("skuId") REFERENCES "Sku"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectPart" ADD CONSTRAINT "ProjectPart_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectPart" ADD CONSTRAINT "ProjectPart_skuId_fkey" FOREIGN KEY ("skuId") REFERENCES "Sku"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectTemplate" ADD CONSTRAINT "ProjectTemplate_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Quantities planned by hand on the old project stock rows become the project's parts list.
-- Rows made by a bill or a purchase only copied the bought quantity, so they are no plan.
INSERT INTO "ProjectPart" ("id", "projectId", "skuId", "groupName", "quantity", "createdAt", "updatedAt")
SELECT md5(random()::text || clock_timestamp()::text || p."id" || x."skuId")::uuid::text, p."id", x."skuId", '', sum(x."plannedRequirement"),
  (now() AT TIME ZONE 'UTC'), (now() AT TIME ZONE 'UTC')
FROM "ProjectStockPosition" x
JOIN "Project" p ON p."tenantId" = x."tenantId" AND lower(trim(p."name")) = lower(trim(x."project"))
JOIN "Sku" s ON s."id" = x."skuId" AND s."tenantId" = x."tenantId" AND s."deletedAt" IS NULL
WHERE x."deletedAt" IS NULL AND x."plannedRequirement" > 0
  AND x."reference" NOT LIKE 'BILL-%' AND x."reference" NOT LIKE 'PUR-%'
GROUP BY p."id", x."skuId"
ON CONFLICT DO NOTHING;
