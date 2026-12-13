import { beforeEach, describe, expect, it } from "vitest";
import { getDb } from "@/lib/db";
import { expireUncollectedOrders } from "@/lib/expiry";
import { createOrderWithCheckout } from "@/lib/orders";
import {
  collectionWindow,
  formatMinutesOfDay,
  isWithinOpeningHours,
  kitchenAvailability,
  parseTimeInput,
  readyExpiresAt,
} from "@/lib/order-policy";
import { runPayouts } from "@/lib/payouts";
import { createTestOrder, createTestVendor, fakeGateway, resetDb } from "./helpers";

// 2026-12-13 is a Sunday; Lagos is UTC+1, so 10:00Z is 11:00 WAT.
const at = (hhmmUtc: string) => new Date(`2026-12-13T${hhmmUtc}:00.000Z`);

describe("ready expiry policy", () => {
  it("expires three hours after ready during the day", () => {
    expect(readyExpiresAt(at("08:00")).toISOString()).toBe(at("11:00").toISOString());
  });

  it("caps at 11:58 PM Lagos on the day it became ready", () => {
    // Ready 21:30 WAT (20:30Z): three hours would pass midnight, so cap at 22:58Z.
    expect(readyExpiresAt(at("20:30")).toISOString()).toBe(at("22:58").toISOString());
  });

  it("always gives at least the 30 minute warm window", () => {
    // Ready 23:50 WAT (22:50Z): end of day is 8 minutes away, floor is 30 minutes.
    expect(readyExpiresAt(at("22:50")).toISOString()).toBe(at("23:20").toISOString());
  });

  it("reports warm and expiry countdowns", () => {
    const ready = at("08:00");
    const early = collectionWindow(ready, at("08:10"));
    expect(early.warmRemainingMs).toBe(20 * 60 * 1000);
    expect(early.expired).toBe(false);
    const late = collectionWindow(ready, at("11:30"));
    expect(late.expired).toBe(true);
    expect(late.expiresInMs).toBe(0);
  });
});

describe("opening hours", () => {
  it("treats missing hours as always within hours", () => {
    expect(isWithinOpeningHours(null, null, at("03:00"))).toBe(true);
    expect(isWithinOpeningHours(480, null, at("03:00"))).toBe(true);
  });

  it("uses Lagos time, not UTC", () => {
    // 08:00 to 23:00 WAT. 06:30Z is 07:30 WAT (closed); 07:30Z is 08:30 WAT (open).
    expect(isWithinOpeningHours(480, 1380, at("06:30"))).toBe(false);
    expect(isWithinOpeningHours(480, 1380, at("07:30"))).toBe(true);
    expect(isWithinOpeningHours(480, 1380, at("22:30"))).toBe(false);
  });

  it("supports hours that cross midnight", () => {
    // 18:00 to 02:00 WAT.
    expect(isWithinOpeningHours(1080, 120, at("22:00"))).toBe(true);
    expect(isWithinOpeningHours(1080, 120, at("00:30"))).toBe(true);
    expect(isWithinOpeningHours(1080, 120, at("10:00"))).toBe(false);
  });

  it("formats and parses times", () => {
    expect(formatMinutesOfDay(480)).toBe("8:00 AM");
    expect(formatMinutesOfDay(0)).toBe("12:00 AM");
    expect(formatMinutesOfDay(1380)).toBe("11:00 PM");
    expect(parseTimeInput("08:05")).toBe(485);
    expect(parseTimeInput("24:00")).toBeNull();
  });

  it("gives a reason when the manual switch or hours close the kitchen", () => {
    expect(
      kitchenAvailability({ isOpen: false, opensAtMinutes: null, closesAtMinutes: null })
        .open
    ).toBe(false);
    const closed = kitchenAvailability(
      { isOpen: true, opensAtMinutes: 480, closesAtMinutes: 1380 },
      at("03:00")
    );
    expect(closed.open).toBe(false);
    expect(closed.reason).toContain("8:00 AM to 11:00 PM");
  });
});

describe("uncollected orders", () => {
  beforeEach(async () => {
    await resetDb();
  });

  it("expires a stale READY order without refunding and still pays the kitchen", async () => {
    const vendor = await createTestVendor();
    const { order } = await createTestOrder({ vendorId: vendor.id, status: "READY" });
    const now = new Date();
    await getDb().order.update({
      where: { id: order.id },
      data: { readyAt: new Date(now.getTime() - 4 * 60 * 60 * 1000) },
    });

    const expired = await expireUncollectedOrders({ now });
    expect(expired).toEqual([order.id]);
    // Idempotent.
    expect(await expireUncollectedOrders({ now })).toEqual([]);

    const fresh = await getDb().order.findUniqueOrThrow({ where: { id: order.id } });
    expect(fresh.status).toBe("EXPIRED");
    expect(fresh.expiredAt).not.toBeNull();
    expect(await getDb().refund.count()).toBe(0);

    const result = await runPayouts({
      gateway: fakeGateway(),
      enabled: true,
      vendorId: vendor.id,
    });
    expect(result.totalKobo).toBe(245_000);
  });

  it("leaves a fresh READY order alone", async () => {
    const vendor = await createTestVendor();
    const { order } = await createTestOrder({ vendorId: vendor.id, status: "READY" });
    await getDb().order.update({
      where: { id: order.id },
      data: { readyAt: new Date() },
    });
    expect(await expireUncollectedOrders()).toEqual([]);
  });
});

describe("collector name and closed hours at checkout", () => {
  beforeEach(async () => {
    await resetDb();
  });

  it("stores who is collecting", async () => {
    const vendor = await createTestVendor();
    const result = await createOrderWithCheckout(
      {
        vendorSlug: vendor.slug,
        items: [{ menuItemId: vendor.menuItems[0].id, quantity: 1, modifierIds: [] }],
        customerName: "Ada Obi",
        customerPhone: "08012345678",
        customerEmail: "ada@example.com",
        pickupSlot: "ASAP",
        collectorName: "Tunde",
      },
      fakeGateway()
    );
    expect(result.ok).toBe(true);
    const order = await getDb().order.findUniqueOrThrow({
      where: { reference: result.orderReference! },
    });
    expect(order.collectorName).toBe("Tunde");
  });

  it("refuses orders outside opening hours", async () => {
    const vendor = await createTestVendor();
    const minutes = new Date(Date.now() + 60 * 60 * 1000);
    const nowMinutes = minutes.getUTCHours() * 60 + minutes.getUTCMinutes();
    // A one hour window that ended 2 hours ago.
    const closes = (nowMinutes - 120 + 1440) % 1440;
    const opens = (closes - 60 + 1440) % 1440;
    await getDb().vendor.update({
      where: { id: vendor.id },
      data: { opensAtMinutes: opens, closesAtMinutes: closes },
    });
    const result = await createOrderWithCheckout(
      {
        vendorSlug: vendor.slug,
        items: [{ menuItemId: vendor.menuItems[0].id, quantity: 1, modifierIds: [] }],
        customerName: "Ada Obi",
        customerPhone: "08012345678",
        customerEmail: "ada@example.com",
        pickupSlot: "ASAP",
      },
      fakeGateway()
    );
    expect(result.ok).toBe(false);
    expect(result.error).toContain("closed");
    expect(result.error).toContain("Open daily");
  });
});
