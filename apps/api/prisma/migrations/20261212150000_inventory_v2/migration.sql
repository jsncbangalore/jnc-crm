-- Inventory page v2: one stock number, full history, shared buying list, item photos.

-- DropIndex
DROP INDEX IF EXISTS "StockMovement_skuId_idx";

-- AlterTable
ALTER TABLE "Invoice" ADD COLUMN     "stockApplied" JSONB;

-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "stockApplied" JSONB;

-- AlterTable
ALTER TABLE "ProjectStockPosition" ADD COLUMN     "skuId" TEXT;

-- AlterTable
ALTER TABLE "Sku" ADD COLUMN     "avgCost" DOUBLE PRECISION,
ADD COLUMN     "isService" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "StockItem" ALTER COLUMN "quantityOnHand" SET DEFAULT 0,
ALTER COLUMN "quantityOnHand" SET DATA TYPE DOUBLE PRECISION,
ALTER COLUMN "quantityReserved" SET DEFAULT 0,
ALTER COLUMN "quantityReserved" SET DATA TYPE DOUBLE PRECISION;

-- AlterTable
ALTER TABLE "StockMovement" ADD COLUMN     "balanceAfter" DOUBLE PRECISION,
ADD COLUMN     "change" DOUBLE PRECISION,
ADD COLUMN     "note" TEXT,
ADD COLUMN     "project" TEXT,
ADD COLUMN     "unitCost" DOUBLE PRECISION,
ALTER COLUMN "quantity" SET DATA TYPE DOUBLE PRECISION;

-- AlterTable
ALTER TABLE "StockTransfer" ALTER COLUMN "quantity" SET DATA TYPE DOUBLE PRECISION;

-- CreateTable
CREATE TABLE "StockCheck" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "skuId" TEXT NOT NULL,
    "projectQty" DOUBLE PRECISION NOT NULL,
    "warehouseQty" DOUBLE PRECISION NOT NULL,
    "resolvedQty" DOUBLE PRECISION,
    "resolvedById" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StockCheck_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BuyListItem" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "skuId" TEXT NOT NULL,
    "project" TEXT NOT NULL DEFAULT '',
    "quantity" DOUBLE PRECISION NOT NULL,
    "addedByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BuyListItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SkuPhoto" (
    "skuId" TEXT NOT NULL,
    "data" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SkuPhoto_pkey" PRIMARY KEY ("skuId")
);

-- CreateIndex
CREATE INDEX "StockCheck_tenantId_resolvedAt_idx" ON "StockCheck"("tenantId", "resolvedAt");

-- CreateIndex
CREATE UNIQUE INDEX "BuyListItem_tenantId_skuId_project_key" ON "BuyListItem"("tenantId", "skuId", "project");

-- CreateIndex
CREATE INDEX "ProjectStockPosition_skuId_idx" ON "ProjectStockPosition"("skuId");

-- CreateIndex
CREATE INDEX "StockMovement_skuId_createdAt_idx" ON "StockMovement"("skuId", "createdAt");

-- CreateIndex
CREATE INDEX "StockMovement_referenceType_referenceId_idx" ON "StockMovement"("referenceType", "referenceId");

-- AddForeignKey
ALTER TABLE "ProjectStockPosition" ADD CONSTRAINT "ProjectStockPosition_skuId_fkey" FOREIGN KEY ("skuId") REFERENCES "Sku"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockCheck" ADD CONSTRAINT "StockCheck_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockCheck" ADD CONSTRAINT "StockCheck_skuId_fkey" FOREIGN KEY ("skuId") REFERENCES "Sku"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BuyListItem" ADD CONSTRAINT "BuyListItem_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BuyListItem" ADD CONSTRAINT "BuyListItem_skuId_fkey" FOREIGN KEY ("skuId") REFERENCES "Sku"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SkuPhoto" ADD CONSTRAINT "SkuPhoto_skuId_fkey" FOREIGN KEY ("skuId") REFERENCES "Sku"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Join the two old stock numbers into one
-- Before: ProjectStockPosition (shown on the Inventory page) and StockItem (used by orders) were kept apart.
-- After:  StockItem is the total. ProjectStockPosition.presentStock is the part of it marked for a project.
-- The number the page showed is kept. Where the two differed, both old numbers are saved in "StockCheck".

-- Work is not goods
UPDATE "Sku" SET "isService" = true
WHERE "packageType" ILIKE 'service' OR "category" ILIKE 'service%' OR "hsnCode" LIKE '99%' OR "skuCode" ILIKE 'SKU-SVC%';

-- Link project rows to their item: by code, else by name (the same rule the page used)
UPDATE "ProjectStockPosition" p SET "skuId" = (
  SELECT s."id" FROM "Sku" s
  WHERE s."tenantId" = p."tenantId" AND lower(trim(s."skuCode")) = lower(trim(p."itemCode"))
  ORDER BY (s."deletedAt" IS NOT NULL), s."createdAt" LIMIT 1
) WHERE trim(p."itemCode") <> '';
UPDATE "ProjectStockPosition" p SET "skuId" = (
  SELECT s."id" FROM "Sku" s
  WHERE s."tenantId" = p."tenantId" AND s."deletedAt" IS NULL AND lower(trim(s."name")) = lower(trim(p."partValue"))
  ORDER BY s."createdAt" LIMIT 1
) WHERE p."skuId" IS NULL AND trim(coalesce(p."partValue", '')) <> '';

DO $$
DECLARE
  r RECORD;
  it RECORD;
  v_sku TEXT;
  v_wh TEXT;
  v_item TEXT;
  v_diff DOUBLE PRECISION;
  v_left DOUBLE PRECISION;
  v_take DOUBLE PRECISION;
  v_effects JSONB;
BEGIN
  -- Project rows that never had an item get one
  FOR r IN
    SELECT DISTINCT ON (p."tenantId", lower(trim(p."itemCode")), CASE WHEN trim(p."itemCode") = '' THEN p."id" END) p.*
    FROM "ProjectStockPosition" p WHERE p."skuId" IS NULL AND p."deletedAt" IS NULL
    ORDER BY p."tenantId", lower(trim(p."itemCode")), CASE WHEN trim(p."itemCode") = '' THEN p."id" END, p."createdAt"
  LOOP
    v_sku := md5(random()::text || clock_timestamp()::text || r."id")::uuid::text;
    INSERT INTO "Sku" ("id", "tenantId", "skuCode", "name", "category", "unit", "packageType", "unitPrice", "costPrice", "taxRate", "reorderPoint", "reorderQty", "createdAt", "updatedAt")
    VALUES (v_sku, r."tenantId",
      CASE WHEN trim(r."itemCode") = '' THEN 'ITEM-' || upper(substr(md5(r."id"), 1, 8)) ELSE trim(r."itemCode") END,
      coalesce(nullif(trim(r."partValue"), ''), nullif(trim(r."itemCode"), ''), 'Item'),
      'General', r."unit", r."package", 0, 0, 18, 10, 50, (now() AT TIME ZONE 'UTC'), (now() AT TIME ZONE 'UTC'));
    UPDATE "ProjectStockPosition" SET "skuId" = v_sku
    WHERE "skuId" IS NULL AND "tenantId" = r."tenantId"
      AND ("id" = r."id" OR (trim(r."itemCode") <> '' AND lower(trim("itemCode")) = lower(trim(r."itemCode"))));
  END LOOP;

  -- The page showed these rows even when the item itself had been deleted
  UPDATE "Sku" s SET "deletedAt" = NULL
  WHERE s."deletedAt" IS NOT NULL AND EXISTS (SELECT 1 FROM "ProjectStockPosition" p WHERE p."skuId" = s."id" AND p."deletedAt" IS NULL);

  -- One number per item
  FOR r IN
    SELECT s."id", s."tenantId", sum(p."presentStock") AS page_qty,
      coalesce((SELECT sum(i."quantityOnHand") FROM "StockItem" i WHERE i."skuId" = s."id"), 0) AS wh_qty,
      EXISTS (SELECT 1 FROM "StockItem" i WHERE i."skuId" = s."id") AS had_item
    FROM "Sku" s JOIN "ProjectStockPosition" p ON p."skuId" = s."id" AND p."deletedAt" IS NULL
    WHERE NOT s."isService"
    GROUP BY s."id", s."tenantId"
  LOOP
    v_diff := r.page_qty - r.wh_qty;
    CONTINUE WHEN abs(v_diff) < 0.0001;

    SELECT "id" INTO v_wh FROM "Warehouse" WHERE "tenantId" = r."tenantId" AND "deletedAt" IS NULL ORDER BY "createdAt" LIMIT 1;
    IF v_wh IS NULL THEN
      v_wh := md5(random()::text || clock_timestamp()::text || r."tenantId")::uuid::text;
      INSERT INTO "Warehouse" ("id", "tenantId", "code", "name", "city", "createdAt", "updatedAt")
      VALUES (v_wh, r."tenantId", 'MAIN-' || upper(substr(v_wh, 1, 4)), 'Main Warehouse', 'Headquarters', (now() AT TIME ZONE 'UTC'), (now() AT TIME ZONE 'UTC'));
    END IF;
    SELECT "id" INTO v_item FROM "StockItem" WHERE "skuId" = r."id" ORDER BY ("warehouseId" = v_wh) DESC, "createdAt" LIMIT 1;
    IF v_item IS NULL THEN
      v_item := md5(random()::text || clock_timestamp()::text || r."id")::uuid::text;
      INSERT INTO "StockItem" ("id", "skuId", "warehouseId", "quantityOnHand", "quantityReserved", "createdAt", "updatedAt")
      VALUES (v_item, r."id", v_wh, 0, 0, (now() AT TIME ZONE 'UTC'), (now() AT TIME ZONE 'UTC'));
    END IF;

    v_left := v_diff;
    IF v_diff < 0 THEN
      FOR it IN SELECT "id", "quantityOnHand" FROM "StockItem" WHERE "skuId" = r."id" AND "quantityOnHand" > 0 ORDER BY "quantityOnHand" DESC LOOP
        EXIT WHEN v_left >= -0.0001;
        v_take := least(it."quantityOnHand", -v_left);
        UPDATE "StockItem" SET "quantityOnHand" = "quantityOnHand" - v_take, "updatedAt" = (now() AT TIME ZONE 'UTC') WHERE "id" = it."id";
        v_left := v_left + v_take;
      END LOOP;
    END IF;
    IF abs(v_left) >= 0.0001 THEN
      UPDATE "StockItem" SET "quantityOnHand" = "quantityOnHand" + v_left, "updatedAt" = (now() AT TIME ZONE 'UTC') WHERE "id" = v_item;
    END IF;

    INSERT INTO "StockMovement" ("id", "skuId", "type", "quantity", "change", "balanceAfter", "destWarehouseId", "reasonCode", "note", "referenceType", "createdAt")
    SELECT md5(random()::text || clock_timestamp()::text || r."id")::uuid::text, r."id", 'adjustment', abs(v_diff), v_diff, r.page_qty, "warehouseId",
      'Two stock numbers joined', 'Inventory page showed ' || r.page_qty || ', warehouse said ' || r.wh_qty, 'join', (now() AT TIME ZONE 'UTC')
    FROM "StockItem" WHERE "id" = v_item;

    IF r.had_item THEN
      INSERT INTO "StockCheck" ("id", "tenantId", "skuId", "projectQty", "warehouseQty")
      VALUES (md5(random()::text || clock_timestamp()::text || r."id" || 'c')::uuid::text, r."tenantId", r."id", r.page_qty, r.wh_qty);
    END IF;
  END LOOP;

  -- Old project rows also keep a saved "shortage" that could be out of date
  UPDATE "ProjectStockPosition" SET
    "shortage" = greatest(0, "plannedRequirement" - "presentStock"),
    "status" = CASE
      WHEN "plannedRequirement" > "presentStock" AND "presentStock" > 0 THEN 'Shortage'
      WHEN "plannedRequirement" > "presentStock" THEN 'Critical Shortage'
      WHEN "presentStock" >= "plannedRequirement" * 1.5 THEN 'Surplus'
      ELSE 'Sufficient' END
  WHERE "deletedAt" IS NULL;

  -- Reserved stock: cancelled orders never gave theirs back, so count it again from the open orders
  UPDATE "StockItem" SET "quantityReserved" = 0 WHERE "quantityReserved" <> 0;
  UPDATE "Order" o SET "stockApplied" = jsonb_build_object(
    'state', CASE WHEN o."status" = 'cancelled' THEN 'none' ELSE 'issued' END, 'effects', '[]'::jsonb, 'legacy', true);
  FOR r IN
    SELECT o."id", o."tenantId" FROM "Order" o
    WHERE o."deletedAt" IS NULL AND o."status" NOT IN ('dispatched', 'shipped', 'delivered', 'completed', 'cancelled')
      AND NOT EXISTS (SELECT 1 FROM "Shipment" sh WHERE sh."orderId" = o."id")
  LOOP
    v_effects := '[]'::jsonb;
    FOR it IN
      SELECT l."skuId", sum(l."quantity")::double precision AS qty, min(s."name") AS name FROM "OrderLine" l JOIN "Sku" s ON s."id" = l."skuId"
      WHERE l."orderId" = r."id" AND NOT s."isService" GROUP BY l."skuId"
    LOOP
      v_item := NULL;
      SELECT "id", "warehouseId" INTO v_item, v_wh FROM "StockItem" WHERE "skuId" = it."skuId" ORDER BY "quantityOnHand" DESC LIMIT 1;
      IF v_item IS NULL THEN
        SELECT "id" INTO v_wh FROM "Warehouse" WHERE "tenantId" = r."tenantId" AND "deletedAt" IS NULL ORDER BY "createdAt" LIMIT 1;
        CONTINUE WHEN v_wh IS NULL;
        v_item := md5(random()::text || clock_timestamp()::text || it."skuId")::uuid::text;
        INSERT INTO "StockItem" ("id", "skuId", "warehouseId", "quantityOnHand", "quantityReserved", "createdAt", "updatedAt")
        VALUES (v_item, it."skuId", v_wh, 0, 0, (now() AT TIME ZONE 'UTC'), (now() AT TIME ZONE 'UTC'));
      END IF;
      UPDATE "StockItem" SET "quantityReserved" = "quantityReserved" + it.qty WHERE "id" = v_item;
      v_effects := v_effects || jsonb_build_object('skuId', it."skuId", 'warehouseId', v_wh, 'qty', it.qty, 'name', it.name);
    END LOOP;
    UPDATE "Order" SET "stockApplied" = jsonb_build_object('state', 'reserved', 'effects', v_effects) WHERE "id" = r."id";
  END LOOP;
END $$;
