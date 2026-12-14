-- Cap wrong delivery-code attempts. The code is only four digits, so without
-- a limit a rider holding the food could try all 10,000 codes, mark the order
-- delivered and be paid the delivery fee. Counted in the database so the limit
-- holds across serverless instances.

ALTER TABLE "Order"
  ADD COLUMN "deliveryCodeFailures" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "deliveryCodeLockedUntil" TIMESTAMP(3);
