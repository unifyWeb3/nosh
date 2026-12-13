-- Menu categories (filter chips + photo tiles), structured modifiers,
-- free-text order preferences, post-collection ratings, stored email HTML.

ALTER TABLE "MenuItem" ADD COLUMN "category" TEXT NOT NULL DEFAULT 'Mains';
ALTER TABLE "Order" ADD COLUMN "specialInstructions" TEXT;
ALTER TABLE "Notification" ADD COLUMN "htmlBody" TEXT;

CREATE TABLE "MenuItemModifier" (
    "id" TEXT NOT NULL,
    "menuItemId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "priceKobo" INTEGER NOT NULL DEFAULT 0,
    "available" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MenuItemModifier_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "MenuItemModifier_menuItemId_available_idx" ON "MenuItemModifier"("menuItemId", "available");

ALTER TABLE "MenuItemModifier"
  ADD CONSTRAINT "MenuItemModifier_menuItemId_fkey"
  FOREIGN KEY ("menuItemId") REFERENCES "MenuItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "Rating" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "stars" INTEGER NOT NULL,
    "comment" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Rating_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Rating_orderId_key" ON "Rating"("orderId");

ALTER TABLE "Rating"
  ADD CONSTRAINT "Rating_orderId_fkey"
  FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Backfill categories for the seeded demo kitchens (no-op elsewhere).
UPDATE "MenuItem" SET "category" = 'Rice dishes'
  WHERE lower("name") IN ('jollof rice & chicken', 'fried rice & turkey');
UPDATE "MenuItem" SET "category" = 'Swallows & soups'
  WHERE lower("name") = 'egusi & pounded yam';
UPDATE "MenuItem" SET "category" = 'Suya & wraps'
  WHERE lower("name") IN ('beef suya wrap', 'chicken suya', 'asun', 'masa & suya');
UPDATE "MenuItem" SET "category" = 'Bowls & salads'
  WHERE lower("name") IN ('chicken salad bowl', 'beans & corn bowl', 'fruit cup');
UPDATE "MenuItem" SET "category" = 'Drinks'
  WHERE lower("name") IN ('chapman', 'zobo', 'banana smoothie');

-- Backfill demo modifiers for seeded items (idempotent by name per item).
INSERT INTO "MenuItemModifier" ("id", "menuItemId", "name", "priceKobo", "available", "sortOrder", "createdAt", "updatedAt")
SELECT 'mod-seed-' || m."id" || '-extra-protein', m."id", 'Extra protein', 70000, true, 0, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "MenuItem" m
WHERE lower(m."name") IN ('jollof rice & chicken', 'fried rice & turkey')
  AND NOT EXISTS (SELECT 1 FROM "MenuItemModifier" x WHERE x."menuItemId" = m."id" AND x."name" = 'Extra protein');

INSERT INTO "MenuItemModifier" ("id", "menuItemId", "name", "priceKobo", "available", "sortOrder", "createdAt", "updatedAt")
SELECT 'mod-seed-' || m."id" || '-extra-plantain', m."id", 'Extra plantain', 30000, true, 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "MenuItem" m
WHERE lower(m."name") IN ('jollof rice & chicken', 'beans & plantain')
  AND NOT EXISTS (SELECT 1 FROM "MenuItemModifier" x WHERE x."menuItemId" = m."id" AND x."name" = 'Extra plantain');

INSERT INTO "MenuItemModifier" ("id", "menuItemId", "name", "priceKobo", "available", "sortOrder", "createdAt", "updatedAt")
SELECT 'mod-seed-' || m."id" || '-no-pepper', m."id", 'No pepper', 0, true, 2, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "MenuItem" m
WHERE lower(m."name") IN ('jollof rice & chicken', 'fried rice & turkey', 'beans & plantain', 'egusi & pounded yam')
  AND NOT EXISTS (SELECT 1 FROM "MenuItemModifier" x WHERE x."menuItemId" = m."id" AND x."name" = 'No pepper');

INSERT INTO "MenuItemModifier" ("id", "menuItemId", "name", "priceKobo", "available", "sortOrder", "createdAt", "updatedAt")
SELECT 'mod-seed-' || m."id" || '-extra-pepper', m."id", 'Extra pepper', 0, true, 3, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "MenuItem" m
WHERE lower(m."name") IN ('beef suya wrap', 'chicken suya', 'asun', 'masa & suya')
  AND NOT EXISTS (SELECT 1 FROM "MenuItemModifier" x WHERE x."menuItemId" = m."id" AND x."name" = 'Extra pepper');

INSERT INTO "MenuItemModifier" ("id", "menuItemId", "name", "priceKobo", "available", "sortOrder", "createdAt", "updatedAt")
SELECT 'mod-seed-' || m."id" || '-extra-chicken', m."id", 'Extra chicken', 70000, true, 0, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "MenuItem" m
WHERE lower(m."name") = 'chicken salad bowl'
  AND NOT EXISTS (SELECT 1 FROM "MenuItemModifier" x WHERE x."menuItemId" = m."id" AND x."name" = 'Extra chicken');
