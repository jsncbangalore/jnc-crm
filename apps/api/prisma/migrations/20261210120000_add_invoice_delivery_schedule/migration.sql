-- Purchase orders: keep the delivery schedule typed on the form (it was sent but never stored)
ALTER TABLE "Invoice" ADD COLUMN IF NOT EXISTS "deliverySchedule" TEXT;
