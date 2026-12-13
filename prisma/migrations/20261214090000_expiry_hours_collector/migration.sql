-- Uncollected orders expire (vendor is still paid), kitchen opening hours,
-- and an optional "someone else is collecting" name.

ALTER TYPE "OrderStatus" ADD VALUE IF NOT EXISTS 'EXPIRED';
ALTER TYPE "NotificationEvent" ADD VALUE IF NOT EXISTS 'EXPIRED';

ALTER TABLE "Order" ADD COLUMN "expiredAt" TIMESTAMP(3);
ALTER TABLE "Order" ADD COLUMN "collectorName" TEXT;

ALTER TABLE "Vendor" ADD COLUMN "opensAtMinutes" INTEGER;
ALTER TABLE "Vendor" ADD COLUMN "closesAtMinutes" INTEGER;
