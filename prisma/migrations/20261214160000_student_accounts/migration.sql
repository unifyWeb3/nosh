-- Optional student accounts. Guest checkout stays the default; an account
-- only adds history, saved details and reorder. Sessions are server-side rows
-- like vendor sessions, kept in their own table and cookie.

CREATE TABLE "Student" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "phone" TEXT NOT NULL,
  "email" TEXT,
  "pinHash" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Student_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Student_phone_key" ON "Student"("phone");

CREATE TABLE "StudentSession" (
  "id" TEXT NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "StudentSession_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "StudentSession_tokenHash_key" ON "StudentSession"("tokenHash");
CREATE INDEX "StudentSession_studentId_idx" ON "StudentSession"("studentId");
CREATE INDEX "StudentSession_expiresAt_idx" ON "StudentSession"("expiresAt");

CREATE TABLE "StudentSavedSpot" (
  "id" TEXT NOT NULL,
  "studentId" TEXT NOT NULL,
  "label" TEXT NOT NULL,
  "hall" TEXT NOT NULL,
  "detail" TEXT NOT NULL,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "StudentSavedSpot_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "StudentSavedSpot_studentId_sortOrder_idx" ON "StudentSavedSpot"("studentId", "sortOrder");

ALTER TABLE "Order" ADD COLUMN "studentId" TEXT;
CREATE INDEX "Order_studentId_createdAt_idx" ON "Order"("studentId", "createdAt");

ALTER TABLE "StudentSession" ADD CONSTRAINT "StudentSession_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "StudentSavedSpot" ADD CONSTRAINT "StudentSavedSpot_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Order" ADD CONSTRAINT "Order_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE SET NULL ON UPDATE CASCADE;
