-- Vendor kind separates campus kitchens from transport operators that sell
-- fixed-price tickets. Existing vendors stay kitchens.
CREATE TYPE "VendorKind" AS ENUM ('KITCHEN', 'TRANSPORT');

ALTER TABLE "Vendor"
  ADD COLUMN "kind" "VendorKind" NOT NULL DEFAULT 'KITCHEN';

CREATE INDEX "Vendor_kind_isOpen_idx" ON "Vendor"("kind", "isOpen");
