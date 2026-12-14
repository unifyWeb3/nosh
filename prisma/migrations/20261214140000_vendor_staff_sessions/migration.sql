-- Vendor staff accounts and server-side sessions. A cookie now holds an
-- opaque token; signing out deletes the row, so no browser cache clearing.

CREATE TYPE "StaffRole" AS ENUM ('OWNER', 'STAFF');

CREATE TABLE "VendorStaff" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "phone" TEXT NOT NULL,
  "pinHash" TEXT NOT NULL,
  "role" "StaffRole" NOT NULL DEFAULT 'STAFF',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "VendorStaff_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "VendorStaff_phone_key" ON "VendorStaff"("phone");

CREATE TABLE "VendorStaffVendor" (
  "staffId" TEXT NOT NULL,
  "vendorId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "VendorStaffVendor_pkey" PRIMARY KEY ("staffId","vendorId")
);
CREATE INDEX "VendorStaffVendor_vendorId_idx" ON "VendorStaffVendor"("vendorId");

CREATE TABLE "VendorSession" (
  "id" TEXT NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "staffId" TEXT NOT NULL,
  "activeVendorId" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "VendorSession_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "VendorSession_tokenHash_key" ON "VendorSession"("tokenHash");
CREATE INDEX "VendorSession_staffId_idx" ON "VendorSession"("staffId");
CREATE INDEX "VendorSession_activeVendorId_idx" ON "VendorSession"("activeVendorId");
CREATE INDEX "VendorSession_expiresAt_idx" ON "VendorSession"("expiresAt");

ALTER TABLE "VendorStaffVendor" ADD CONSTRAINT "VendorStaffVendor_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "VendorStaff"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "VendorStaffVendor" ADD CONSTRAINT "VendorStaffVendor_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "VendorSession" ADD CONSTRAINT "VendorSession_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "VendorStaff"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "VendorSession" ADD CONSTRAINT "VendorSession_activeVendorId_fkey" FOREIGN KEY ("activeVendorId") REFERENCES "Vendor"("id") ON DELETE CASCADE ON UPDATE CASCADE;
