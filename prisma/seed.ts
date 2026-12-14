/**
 * Idempotent demo seed for Nosh.
 *
 *   npm run seed
 *
 * Three kitchens, five menu items each, past collected orders and one
 * settlement batch. Seeded orders are identified by the NOSH-SEED- reference
 * prefix and are removed and recreated on every run, so the seed can be run
 * repeatedly without duplicating demo data.
 */
import type { Prisma } from "@prisma/client";
import { hashPin } from "../lib/auth";
import { createPrismaClient } from "../lib/db";

const prisma = createPrismaClient();

const DEMO_PIN = "123456";

interface SeedItem {
  name: string;
  description: string;
  category: string;
  priceKobo: number;
  modifiers?: Array<{ name: string; priceKobo: number }>;
}

interface SeedVendor {
  slug: string;
  name: string;
  kind?: "KITCHEN" | "TRANSPORT";
  location: string;
  prepMinutes: number;
  payoutBankCode: string;
  payoutAccountNumber: string;
  payoutAccountName: string;
  splitReferenceCode: string | null;
  items: SeedItem[];
}

const VENDORS: SeedVendor[] = [
  {
    slug: "mama-put",
    name: "Mama Put Kitchen",
    location: "Faculty of Technology",
    prepMinutes: 15,
    payoutBankCode: "058",
    payoutAccountNumber: "0123456789",
    payoutAccountName: "MAMA PUT KITCHEN",
    splitReferenceCode: null,
    items: [
      {
        name: "Jollof rice & chicken",
        description: "Smoky party jollof, grilled chicken, fried plantain.",
        category: "Rice dishes",
        priceKobo: 230_000,
        modifiers: [
          { name: "Extra protein", priceKobo: 70_000 },
          { name: "Extra plantain", priceKobo: 30_000 },
          { name: "No pepper", priceKobo: 0 },
        ],
      },
      {
        name: "Fried rice & turkey",
        description: "Vegetable fried rice with peppered turkey.",
        category: "Rice dishes",
        priceKobo: 280_000,
        modifiers: [
          { name: "Extra protein", priceKobo: 70_000 },
          { name: "No pepper", priceKobo: 0 },
        ],
      },
      {
        name: "Beans & plantain",
        description: "Ewa agoyin with soft plantain and pepper sauce.",
        category: "Mains",
        priceKobo: 120_000,
        modifiers: [
          { name: "Extra plantain", priceKobo: 30_000 },
          { name: "No pepper", priceKobo: 0 },
        ],
      },
      {
        name: "Egusi & pounded yam",
        description: "Melon soup with stockfish, served with pounded yam.",
        category: "Swallows & soups",
        priceKobo: 200_000,
        modifiers: [{ name: "No pepper", priceKobo: 0 }],
      },
      {
        name: "Chapman",
        description: "Chilled campus Chapman with cucumber and orange.",
        category: "Drinks",
        priceKobo: 70_000,
      },
    ],
  },
  {
    slug: "suya-spot",
    name: "Suya Spot",
    location: "Awaiting area, SUB",
    prepMinutes: 12,
    payoutBankCode: "033",
    payoutAccountNumber: "0987654321",
    payoutAccountName: "SUYA SPOT VENTURES",
    splitReferenceCode: null,
    items: [
      {
        name: "Beef suya wrap",
        description: "Yaji-spiced beef, onions and tomato in a warm wrap.",
        category: "Suya & wraps",
        priceKobo: 180_000,
        modifiers: [{ name: "Extra pepper", priceKobo: 0 }],
      },
      {
        name: "Chicken suya",
        description: "Charcoal-grilled chicken skewers with extra yaji.",
        category: "Suya & wraps",
        priceKobo: 200_000,
        modifiers: [{ name: "Extra pepper", priceKobo: 0 }],
      },
      {
        name: "Asun",
        description: "Peppered goat meat, smoky and hot.",
        category: "Suya & wraps",
        priceKobo: 250_000,
        modifiers: [{ name: "Extra pepper", priceKobo: 0 }],
      },
      {
        name: "Masa & suya",
        description: "Fermented rice cakes with beef suya.",
        category: "Suya & wraps",
        priceKobo: 150_000,
        modifiers: [{ name: "Extra pepper", priceKobo: 0 }],
      },
      {
        name: "Zobo",
        description: "Hibiscus cooler with ginger and pineapple.",
        category: "Drinks",
        priceKobo: 50_000,
      },
    ],
  },
  {
    slug: "green-bowl",
    name: "Green Bowl",
    location: "Faculty of Science",
    prepMinutes: 10,
    payoutBankCode: "057",
    payoutAccountNumber: "1122334455",
    payoutAccountName: "GREEN BOWL CAFE",
    splitReferenceCode: null,
    items: [
      {
        name: "Chicken salad bowl",
        description: "Grilled chicken, greens, avocado and sesame dressing.",
        category: "Bowls & salads",
        priceKobo: 220_000,
        modifiers: [{ name: "Extra chicken", priceKobo: 70_000 }],
      },
      {
        name: "Beans & corn bowl",
        description: "Honey beans, sweetcorn, tomato and herbs.",
        category: "Bowls & salads",
        priceKobo: 130_000,
      },
      {
        name: "Grilled fish & veggies",
        description: "Croaker fillet with seasonal vegetables.",
        category: "Mains",
        priceKobo: 260_000,
      },
      {
        name: "Banana smoothie",
        description: "Banana, yoghurt and a touch of honey.",
        category: "Drinks",
        priceKobo: 90_000,
      },
      {
        name: "Fruit cup",
        description: "Pineapple, watermelon and pawpaw.",
        category: "Bowls & salads",
        priceKobo: 60_000,
      },
    ],
  },
  {
    slug: "oau-shuttle",
    name: "OAU Campus Shuttle",
    kind: "TRANSPORT",
    location: "Main Gate, OAU",
    prepMinutes: 5,
    payoutBankCode: "058",
    payoutAccountNumber: "0123456789",
    payoutAccountName: "OAU CAMPUS SHUTTLE",
    splitReferenceCode: null,
    items: [
      {
        name: "Main Gate to Faculty of Technology",
        description: "One way. Valid today, show your ticket code when you board.",
        category: "Campus routes",
        priceKobo: 20_000,
      },
      {
        name: "Awolowo Hall to Faculty of Technology",
        description: "One way. Valid today, show your ticket code when you board.",
        category: "Campus routes",
        priceKobo: 15_000,
      },
      {
        name: "Moremi Hall to Faculty of Science",
        description: "One way. Valid today, show your ticket code when you board.",
        category: "Campus routes",
        priceKobo: 15_000,
      },
      {
        name: "Faculty of Arts to Main Gate",
        description: "One way. Valid today, show your ticket code when you board.",
        category: "Campus routes",
        priceKobo: 20_000,
      },
      {
        name: "SUB to Awolowo Hall",
        description: "One way. Valid today, show your ticket code when you board.",
        category: "Campus routes",
        priceKobo: 15_000,
      },
    ],
  },
];

const CUSTOMERS = [
  { name: "Ada Obi", phone: "08012345678", email: "ada.obi@example.com" },
  { name: "Tunde Bakare", phone: "08123456789", email: "tunde.b@example.com" },
  { name: "Chioma Eze", phone: "09034567890", email: "chioma.eze@example.com" },
  { name: "Femi Adeyemi", phone: "07045678901", email: "femi.a@example.com" },
  { name: "Nneka Okoro", phone: "08056789012", email: "nneka.okoro@example.com" },
  { name: "Seyi Ajayi", phone: "08167890123", email: "seyi.ajayi@example.com" },
];

async function main(): Promise<void> {
  console.log("Seeding Nosh demo data…");

  // Remove previous demo orders first (payments cascade), then demo payouts.
  const removedOrders = await prisma.order.deleteMany({
    where: { reference: { startsWith: "NOSH-SEED-" } },
  });
  const removedPayouts = await prisma.payout.deleteMany({
    where: { reference: { startsWith: "PAYOUT-SEED-" } },
  });
  if (removedOrders.count > 0 || removedPayouts.count > 0) {
    console.log(
      `  cleaned ${removedOrders.count} demo orders and ${removedPayouts.count} demo payouts`
    );
  }

  await prisma.setting.upsert({
    where: { key: "platformFeeKobo" },
    create: { key: "platformFeeKobo", value: "5000" },
    update: { value: "5000" },
  });

  const vendors: Array<{
    vendor: { id: string; slug: string; name: string };
    menuItems: Array<{
      id: string;
      name: string;
      priceKobo: number;
      description: string | null;
    }>;
  }> = [];

  for (const seed of VENDORS) {
    const vendor = await prisma.vendor.upsert({
      where: { slug: seed.slug },
      create: {
        slug: seed.slug,
        name: seed.name,
        kind: seed.kind ?? "KITCHEN",
        location: seed.location,
        prepMinutes: seed.prepMinutes,
        isOpen: true,
        pinHash: hashPin(DEMO_PIN),
        payoutBankCode: seed.payoutBankCode,
        payoutAccountNumber: seed.payoutAccountNumber,
        payoutAccountName: seed.payoutAccountName,
        splitReferenceCode: seed.splitReferenceCode,
      },
      update: {
        name: seed.name,
        kind: seed.kind ?? "KITCHEN",
        location: seed.location,
        prepMinutes: seed.prepMinutes,
        isOpen: true,
        pinHash: hashPin(DEMO_PIN),
        payoutBankCode: seed.payoutBankCode,
        payoutAccountNumber: seed.payoutAccountNumber,
        payoutAccountName: seed.payoutAccountName,
        splitReferenceCode: seed.splitReferenceCode,
      },
    });

    await prisma.menuItem.deleteMany({ where: { vendorId: vendor.id } });
    const menuItems = [];
    for (const [index, item] of seed.items.entries()) {
      const created = await prisma.menuItem.create({
        data: {
          vendorId: vendor.id,
          name: item.name,
          description: item.description,
          category: item.category,
          priceKobo: item.priceKobo,
          sortOrder: index,
          available: true,
          modifiers: {
            create: (item.modifiers ?? []).map((mod, modIndex) => ({
              name: mod.name,
              priceKobo: mod.priceKobo,
              sortOrder: modIndex,
            })),
          },
        },
      });
      menuItems.push(created);
    }

    vendors.push({ vendor, menuItems });
    console.log(`  ${seed.name}: ${menuItems.length} menu items`);
  }

  // Demo staff accounts. Phone numbers and the shared demo PIN are listed
  // only in the README demo section, never printed by this script.
  const demoNames: Record<string, string> = {
    "mama-put": "Mama Put Owner",
    "suya-spot": "Suya Spot Owner",
    "green-bowl": "Green Bowl Owner",
    "oau-shuttle": "Shuttle Desk",
  };
  const demoPhones: Record<string, string> = {
    "mama-put": "08000000001",
    "suya-spot": "08000000002",
    "green-bowl": "08000000003",
    "oau-shuttle": "08000000004",
  };
  for (const entry of vendors) {
    const staff = await prisma.vendorStaff.upsert({
      where: { phone: demoPhones[entry.vendor.slug] },
      update: {},
      create: {
        name: demoNames[entry.vendor.slug],
        phone: demoPhones[entry.vendor.slug],
        pinHash: hashPin(DEMO_PIN),
        role: "OWNER",
      },
      select: { id: true },
    });
    await prisma.vendorStaffVendor.upsert({
      where: {
        staffId_vendorId: { staffId: staff.id, vendorId: entry.vendor.id },
      },
      update: {},
      create: { staffId: staff.id, vendorId: entry.vendor.id },
    });
  }
  const demoOwner = await prisma.vendorStaff.upsert({
    where: { phone: "08000000009" },
    update: {},
    create: {
      name: "Nosh Demo Owner",
      phone: "08000000009",
      pinHash: hashPin(DEMO_PIN),
      role: "OWNER",
    },
    select: { id: true },
  });
  for (const entry of vendors) {
    await prisma.vendorStaffVendor.upsert({
      where: {
        staffId_vendorId: { staffId: demoOwner.id, vendorId: entry.vendor.id },
      },
      update: {},
      create: { staffId: demoOwner.id, vendorId: entry.vendor.id },
    });
  }

  // Campus-wide default delivery zones. A kitchen can override these with its
  // own list from the admin Delivery tab.
  const defaultZones = [
    { name: "Moremi Hall", feeKobo: 30_000, sortOrder: 1 },
    { name: "Awolowo Hall", feeKobo: 30_000, sortOrder: 2 },
    { name: "Fajuyi Hall", feeKobo: 35_000, sortOrder: 3 },
    { name: "Angola Hall", feeKobo: 35_000, sortOrder: 4 },
    { name: "Off-campus, Ibadan Road", feeKobo: 50_000, sortOrder: 5 },
  ];
  for (const zone of defaultZones) {
    const existing = await prisma.deliveryZone.findFirst({
      where: { vendorId: null, name: zone.name },
      select: { id: true },
    });
    if (existing) {
      await prisma.deliveryZone.update({
        where: { id: existing.id },
        data: { feeKobo: zone.feeKobo, sortOrder: zone.sortOrder, active: true },
      });
    } else {
      await prisma.deliveryZone.create({
        data: { vendorId: null, ...zone, active: true },
      });
    }
  }
  console.log(`  delivery: ${defaultZones.length} default zones`);

  // Demo rider for the delivery flow. The PIN is the shared demo PIN listed
  // only in the README demo section.
  await prisma.rider.upsert({
    where: { phone: "08000000011" },
    update: {
      name: "Nosh Demo Rider",
      approved: true,
      bankCode: "058",
      accountNumber: "0123456789",
      accountName: "NOSH DEMO RIDER",
    },
    create: {
      name: "Nosh Demo Rider",
      phone: "08000000011",
      pinHash: hashPin(DEMO_PIN),
      approved: true,
      bankCode: "058",
      accountNumber: "0123456789",
      accountName: "NOSH DEMO RIDER",
    },
  });

  // Demo student account for the account, history and reorder flow.
  await prisma.student.upsert({
    where: { phone: "08000000010" },
    update: {},
    create: {
      name: "Ada Obi",
      phone: "08000000010",
      email: "ada.obi@example.com",
      pinHash: hashPin(DEMO_PIN),
    },
  });

  // Six past collected orders per kitchen, spread over the last few days.
  const createdOrders: Array<{
    id: string;
    vendorId: string;
    subtotalKobo: number;
    reference: string;
  }> = [];

  for (const [vendorIndex, entry] of vendors.entries()) {
    const seed = VENDORS[vendorIndex];
    if (seed.kind === "TRANSPORT") continue;
    for (let orderIndex = 0; orderIndex < 6; orderIndex += 1) {
      const customer = CUSTOMERS[(vendorIndex * 2 + orderIndex) % CUSTOMERS.length];
      const first = entry.menuItems[orderIndex % entry.menuItems.length];
      const second = entry.menuItems[(orderIndex + 2) % entry.menuItems.length];
      const includeSecond = orderIndex % 2 === 0;
      const items = [
        {
          menuItemId: first.id,
          name: first.name,
          priceKobo: first.priceKobo,
          quantity: 1,
        },
        ...(includeSecond
          ? [
              {
                menuItemId: second.id,
                name: second.name,
                priceKobo: second.priceKobo,
                quantity: 1,
              },
            ]
          : []),
      ];
      const subtotalKobo = items.reduce(
        (sum, item) => sum + item.priceKobo * item.quantity,
        0
      );
      const platformFeeKobo = 5_000;
      const totalKobo = subtotalKobo + platformFeeKobo;
      const reference = `NOSH-SEED-${seed.slug
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, "")}-${String(orderIndex + 1).padStart(2, "0")}`;
      const daysAgo = (orderIndex % 3) + 1;
      const createdAt = new Date(
        Date.now() - daysAgo * 24 * 60 * 60 * 1000 - orderIndex * 37 * 60 * 1000
      );
      const collectedAt = new Date(createdAt.getTime() + 22 * 60 * 1000);
      const pickupCode = `DM${vendorIndex + 2}${String(orderIndex + 2).padStart(3, "0")}`;

      const order = await prisma.order.create({
        data: {
          vendorId: entry.vendor.id,
          reference,
          customerName: customer.name,
          customerPhone: customer.phone,
          customerEmail: customer.email,
          itemsJson: items as unknown as Prisma.InputJsonValue,
          subtotalKobo,
          platformFeeKobo,
          totalKobo,
          pickupCode,
          pickupSlot: orderIndex % 2 === 0 ? "ASAP" : "In 30 minutes",
          status: "COLLECTED",
          paidAt: new Date(createdAt.getTime() + 2 * 60 * 1000),
          acceptedAt: new Date(createdAt.getTime() + 5 * 60 * 1000),
          readyAt: new Date(createdAt.getTime() + 18 * 60 * 1000),
          collectedAt,
          createdAt,
          payment: {
            create: {
              reference,
              fullName: customer.name,
              email: customer.email,
              amountKobo: totalKobo,
              currency: "NGN",
              channel: orderIndex % 2 === 0 ? "card" : "bank_transfer",
              method: "CHECKOUT",
              status: "SUCCESSFUL",
              novacFee: 1_500,
              verifiedAt: new Date(createdAt.getTime() + 2 * 60 * 1000),
              lastVerifyAt: new Date(createdAt.getTime() + 2 * 60 * 1000),
              events: {
                create: [
                  {
                    fromStatus: null,
                    toStatus: "INITIATED",
                    source: "INIT",
                    createdAt,
                  },
                  {
                    fromStatus: "INITIATED",
                    toStatus: "SUCCESSFUL",
                    source: "VERIFY",
                    createdAt: new Date(createdAt.getTime() + 2 * 60 * 1000),
                  },
                ],
              },
            },
          },
        },
      });

      createdOrders.push({
        id: order.id,
        vendorId: entry.vendor.id,
        subtotalKobo,
        reference,
      });

      // A few demo ratings so vendor averages have something honest to show.
      if (orderIndex < 3) {
        await prisma.rating.create({
          data: {
            orderId: order.id,
            stars: [5, 4, 5][orderIndex],
            comment:
              orderIndex === 1
                ? "Good food, ready on time."
                : "Exactly as ordered. Will reorder.",
            createdAt: new Date(collectedAt.getTime() + 30 * 60 * 1000),
          },
        });
      }
    }
    console.log(`  ${seed.name}: 6 collected orders`);
  }

  // One clearly labelled demo settlement batch for the first kitchen. It covers
  // two collected orders; the rest stay unassigned so a payout run has work.
  const firstVendor = vendors[0];
  const batchOrders = createdOrders.filter(
    (order) => order.vendorId === firstVendor.vendor.id
  ).slice(0, 2);
  const batchAmount = batchOrders.reduce(
    (sum, order) => sum + order.subtotalKobo,
    0
  );
  const payout = await prisma.payout.create({
    data: {
      vendorId: firstVendor.vendor.id,
      reference: `PAYOUT-SEED-${firstVendor.vendor.slug
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, "")}-01`,
      bankCode: VENDORS[0].payoutBankCode,
      accountNumber: VENDORS[0].payoutAccountNumber,
      accountName: VENDORS[0].payoutAccountName,
      amountKobo: batchAmount,
      narration: `Demo settlement for ${VENDORS[0].name}`,
      purpose: `Seed batch: ${batchOrders.length} collected orders`,
      status: "SIMULATED",
      failureReason:
        "Seeded demo batch. No real transfer was made; labelled SIMULATED.",
      orderIds: batchOrders.map((order) => order.id),
      completedAt: new Date(Date.now() - 24 * 60 * 60 * 1000),
    },
  });

  await prisma.order.updateMany({
    where: { id: { in: batchOrders.map((order) => order.id) } },
    data: { payoutId: payout.id },
  });

  console.log(
    `  settlement batch ${payout.reference}: ${batchOrders.length} orders, ₦${(
      batchAmount / 100
    ).toLocaleString("en-NG")} subtotal, SIMULATED`
  );
  console.log("");
  console.log("Demo ready.");
  console.log(`  Student homes: /v/mama-put, /v/suya-spot, /v/green-bowl`);
  console.log(`  Shuttle tickets: /v/oau-shuttle (set FEATURE_TICKETS=true)`);
  console.log("  Vendor console: /vendor/login");
  console.log("  Admin console: /admin: use ADMIN_PASSWORD from the environment");
}

main()
  .catch((error) => {
    console.error("Seed failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
