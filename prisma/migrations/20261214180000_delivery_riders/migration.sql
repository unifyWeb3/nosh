-- Delivery zones, riders and delivery statuses. Pickup stays the default; a
-- delivery order is one Novac charge that includes the food, platform fee and
-- the zone's flat delivery fee in kobo.

CREATE TYPE "Fulfilment" AS ENUM ('PICKUP', 'DELIVERY');

ALTER TYPE "OrderStatus" ADD VALUE 'ASSIGNED';
ALTER TYPE "OrderStatus" ADD VALUE 'PICKED_UP';
ALTER TYPE "OrderStatus" ADD VALUE 'DELIVERED';

ALTER TYPE "NotificationEvent" ADD VALUE 'PICKED_UP';
ALTER TYPE "NotificationEvent" ADD VALUE 'DELIVERED';

CREATE TYPE "RefundKind" AS ENUM ('FULL', 'PARTIAL');
ALTER TABLE "Refund" ADD COLUMN "kind" "RefundKind" NOT NULL DEFAULT 'FULL';

ALTER TABLE "Order"
  ADD COLUMN "fulfilment" "Fulfilment" NOT NULL DEFAULT 'PICKUP',
  ADD COLUMN "deliveryZoneId" TEXT,
  ADD COLUMN "deliveryZoneName" TEXT,
  ADD COLUMN "deliveryFeeKobo" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "deliveryLandmark" TEXT,
  ADD COLUMN "deliveryCode" TEXT,
  ADD COLUMN "deliveryFeeRefundedKobo" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "deliveryKeepWaitingUntil" TIMESTAMP(3),
  ADD COLUMN "riderId" TEXT,
  ADD COLUMN "riderPayoutId" TEXT,
  ADD COLUMN "assignedAt" TIMESTAMP(3),
  ADD COLUMN "pickedUpAt" TIMESTAMP(3),
  ADD COLUMN "deliveredAt" TIMESTAMP(3),
  ADD COLUMN "deliveryFailedAt" TIMESTAMP(3);

CREATE TABLE "DeliveryZone" (
  "id" TEXT NOT NULL,
  "vendorId" TEXT,
  "name" TEXT NOT NULL,
  "feeKobo" INTEGER NOT NULL,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "DeliveryZone_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Rider" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "phone" TEXT NOT NULL,
  "pinHash" TEXT NOT NULL,
  "approved" BOOLEAN NOT NULL DEFAULT false,
  "bankCode" TEXT,
  "accountNumber" TEXT,
  "accountName" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Rider_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "RiderSession" (
  "id" TEXT NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "riderId" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RiderSession_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "RiderPayout" (
  "id" TEXT NOT NULL,
  "riderId" TEXT NOT NULL,
  "reference" TEXT NOT NULL,
  "bankCode" TEXT NOT NULL,
  "accountNumber" TEXT NOT NULL,
  "accountName" TEXT NOT NULL,
  "amountKobo" INTEGER NOT NULL,
  "narration" TEXT NOT NULL,
  "purpose" TEXT NOT NULL,
  "status" "PayoutStatus" NOT NULL DEFAULT 'PENDING',
  "orderIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "failureReason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "completedAt" TIMESTAMP(3),
  CONSTRAINT "RiderPayout_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "DeliveryZone_vendorId_name_key" ON "DeliveryZone"("vendorId", "name");
CREATE INDEX "DeliveryZone_vendorId_active_idx" ON "DeliveryZone"("vendorId", "active");
CREATE UNIQUE INDEX "Rider_phone_key" ON "Rider"("phone");
CREATE INDEX "Rider_approved_idx" ON "Rider"("approved");
CREATE UNIQUE INDEX "RiderSession_tokenHash_key" ON "RiderSession"("tokenHash");
CREATE INDEX "RiderSession_riderId_idx" ON "RiderSession"("riderId");
CREATE INDEX "RiderSession_expiresAt_idx" ON "RiderSession"("expiresAt");
CREATE UNIQUE INDEX "RiderPayout_reference_key" ON "RiderPayout"("reference");
CREATE INDEX "RiderPayout_riderId_createdAt_idx" ON "RiderPayout"("riderId", "createdAt");
CREATE INDEX "RiderPayout_status_idx" ON "RiderPayout"("status");
CREATE INDEX "Order_riderId_status_idx" ON "Order"("riderId", "status");
CREATE INDEX "Order_fulfilment_status_idx" ON "Order"("fulfilment", "status");
CREATE INDEX "Order_riderPayoutId_idx" ON "Order"("riderPayoutId");

ALTER TABLE "DeliveryZone" ADD CONSTRAINT "DeliveryZone_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "RiderSession" ADD CONSTRAINT "RiderSession_riderId_fkey" FOREIGN KEY ("riderId") REFERENCES "Rider"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "RiderPayout" ADD CONSTRAINT "RiderPayout_riderId_fkey" FOREIGN KEY ("riderId") REFERENCES "Rider"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Order" ADD CONSTRAINT "Order_deliveryZoneId_fkey" FOREIGN KEY ("deliveryZoneId") REFERENCES "DeliveryZone"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Order" ADD CONSTRAINT "Order_riderId_fkey" FOREIGN KEY ("riderId") REFERENCES "Rider"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Order" ADD CONSTRAINT "Order_riderPayoutId_fkey" FOREIGN KEY ("riderPayoutId") REFERENCES "RiderPayout"("id") ON DELETE SET NULL ON UPDATE CASCADE;
