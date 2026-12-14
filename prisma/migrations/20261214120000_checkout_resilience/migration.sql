-- Checkout resilience: one order per double tap, and the hosted checkout URL
-- is stored so an interrupted payment can resume without a new transaction.

ALTER TABLE "Order" ADD COLUMN "idempotencyKey" TEXT;
CREATE UNIQUE INDEX "Order_idempotencyKey_key" ON "Order"("idempotencyKey");

ALTER TABLE "Payment" ADD COLUMN "redirectUrl" TEXT;
