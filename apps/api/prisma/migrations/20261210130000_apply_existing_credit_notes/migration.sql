-- One-time repair for credit notes made before credit notes reduced their invoice.
-- Until now a credit note left its invoice's balanceDue untouched (so the dashboard receivable,
-- the customer summary and the invoice "Due" ignored it), and the receipt form offered the
-- credit note as an open document, so receipts could be allocated to it.
-- From now on the API applies a credit note to its invoice when it is created.

-- Credit notes with the invoice they reference (by number or id, same tenant, active sales invoice).
CREATE TEMP TABLE _cn_ref AS
SELECT cn."id" AS cn_id, inv."id" AS inv_id
FROM "Invoice" cn
JOIN LATERAL (
  SELECT i."id"
  FROM "Invoice" i
  WHERE i."tenantId" = cn."tenantId"
    AND (i."invoiceNumber" = cn."referenceNo" OR i."id" = cn."referenceNo")
    AND i."docType" IN ('tax_invoice', 'sez_invoice')
    AND i."isVoided" = false
  ORDER BY i."invoiceDate" ASC
  LIMIT 1
) inv ON true
WHERE cn."docType" = 'credit_note'
  AND cn."isVoided" = false
  AND cn."referenceNo" IS NOT NULL;

-- 1. Receipts wrongly allocated to a credit note: move them to the invoice the note references.
--    Only live receipts (not reversals, not reversed). The invoice's due drops by the moved amount.
CREATE TEMP TABLE _moved AS
SELECT pa."id" AS alloc_id, r.cn_id, r.inv_id, pa."amount"::numeric AS amount
FROM "PaymentAllocation" pa
JOIN _cn_ref r ON r.cn_id = pa."invoiceId"
JOIN "PaymentRecord" pr ON pr."id" = pa."paymentRecordId"
WHERE pa."paymentType" = 'customer_receipt'
  AND pr."reversalOfId" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "PaymentRecord" rv WHERE rv."reversalOfId" = pr."id");

UPDATE "PaymentAllocation" pa
SET "invoiceId" = m.inv_id
FROM _moved m
WHERE pa."id" = m.alloc_id;

UPDATE "Invoice" i
SET "balanceDue" = GREATEST(0, ROUND((COALESCE(i."balanceDue", i."totalAmount")::numeric - s.moved), 2))
FROM (SELECT inv_id, SUM(amount) AS moved FROM _moved GROUP BY inv_id) s
WHERE i."id" = s.inv_id;

-- The credit notes get back what those receipts had taken off them.
UPDATE "Invoice" cn
SET "balanceDue" = LEAST(cn."totalAmount"::numeric, ROUND((COALESCE(cn."balanceDue", 0)::numeric + s.moved), 2))
FROM (SELECT cn_id, SUM(amount) AS moved FROM _moved GROUP BY cn_id) s
WHERE cn."id" = s.cn_id;

-- 2. Apply each credit note to its invoice, oldest note first, never taking the invoice below 0.
CREATE TEMP TABLE _apply AS
SELECT
  r.cn_id,
  r.inv_id,
  cn."totalAmount"::numeric AS cn_total,
  COALESCE(inv."balanceDue", inv."totalAmount")::numeric AS inv_due,
  SUM(cn."totalAmount"::numeric) OVER (
    PARTITION BY r.inv_id ORDER BY cn."invoiceDate", cn."invoiceNumber"
    ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
  ) AS running
FROM _cn_ref r
JOIN "Invoice" cn ON cn."id" = r.cn_id
JOIN "Invoice" inv ON inv."id" = r.inv_id
WHERE cn."totalAmount" > 0;

ALTER TABLE _apply ADD COLUMN applied numeric;
UPDATE _apply
SET applied = GREATEST(0, LEAST(cn_total, inv_due - (running - cn_total)));

UPDATE "Invoice" i
SET "balanceDue" = GREATEST(0, ROUND(COALESCE(i."balanceDue", i."totalAmount")::numeric - s.applied, 2)),
    "paymentStatus" = CASE
      WHEN COALESCE(i."balanceDue", i."totalAmount")::numeric - s.applied <= 0.01 THEN 'paid'
      WHEN i."dueDate" IS NOT NULL AND i."dueDate" < NOW() THEN 'overdue'
      ELSE 'partial'
    END
FROM (SELECT inv_id, SUM(applied) AS applied FROM _apply GROUP BY inv_id HAVING SUM(applied) > 0) s
WHERE i."id" = s.inv_id;

-- What is left on a credit note (its invoice was already paid) stays as a refund due to the customer.
UPDATE "Invoice" cn
SET "balanceDue" = ROUND(a.cn_total - a.applied, 2),
    "paymentStatus" = CASE WHEN a.cn_total - a.applied <= 0.01 THEN 'paid' ELSE 'unpaid' END
FROM _apply a
WHERE cn."id" = a.cn_id;

-- 3. Fix the status of invoices that received moved receipts but no credit (step 1 only).
UPDATE "Invoice" i
SET "paymentStatus" = CASE
  WHEN COALESCE(i."balanceDue", 0) <= 0.01 THEN 'paid'
  WHEN i."dueDate" IS NOT NULL AND i."dueDate" < NOW() THEN 'overdue'
  WHEN COALESCE(i."balanceDue", 0) < i."totalAmount" - 0.01 THEN 'partial'
  ELSE 'unpaid'
END
WHERE i."id" IN (SELECT inv_id FROM _moved);

DROP TABLE _apply;
DROP TABLE _moved;
DROP TABLE _cn_ref;
