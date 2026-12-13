import { beforeEach, describe, expect, it } from "vitest";
import { getDb } from "@/lib/db";
import { createOrderWithCheckout } from "@/lib/orders";
import { rateCollectedOrder } from "@/lib/ratings";
import { createTestOrder, createTestVendor, fakeGateway, resetDb } from "./helpers";

beforeEach(async () => {
  await resetDb();
});

describe("modifiers and order preferences", () => {
  it("prices modifiers server-side and stores the student's note", async () => {
    const vendor = await createTestVendor();
    const item = vendor.menuItems[0];
    const extra = await getDb().menuItemModifier.create({
      data: { menuItemId: item.id, name: "Extra protein", priceKobo: 70_000 },
    });
    const noPepper = await getDb().menuItemModifier.create({
      data: { menuItemId: item.id, name: "No pepper", priceKobo: 0 },
    });

    const result = await createOrderWithCheckout(
      {
        vendorSlug: vendor.slug,
        items: [
          {
            menuItemId: item.id,
            quantity: 2,
            modifierIds: [extra.id, noPepper.id, extra.id],
          },
        ],
        customerName: "Ada Obi",
        customerPhone: "08012345678",
        customerEmail: "ada@example.com",
        pickupSlot: "ASAP",
        specialInstructions: "No pepper, pack the protein separately.",
      },
      fakeGateway()
    );

    expect(result.ok).toBe(true);
    const order = await getDb().order.findUniqueOrThrow({
      where: { reference: result.orderReference! },
    });
    const expectedUnit = item.priceKobo + 70_000;
    expect(order.subtotalKobo).toBe(expectedUnit * 2);
    expect(order.specialInstructions).toContain("pack the protein separately");
    const items = order.itemsJson as Array<{
      priceKobo: number;
      modifiers: Array<{ name: string; priceKobo: number }>;
    }>;
    expect(items[0].priceKobo).toBe(expectedUnit);
    expect(items[0].modifiers.map((mod) => mod.name)).toEqual([
      "Extra protein",
      "No pepper",
    ]);
  });

  it("rejects a modifier that does not belong to the item", async () => {
    const vendor = await createTestVendor();
    const item = vendor.menuItems[0];

    const result = await createOrderWithCheckout(
      {
        vendorSlug: vendor.slug,
        items: [{ menuItemId: item.id, quantity: 1, modifierIds: ["nope"] }],
        customerName: "Ada Obi",
        customerPhone: "08012345678",
        customerEmail: "ada@example.com",
        pickupSlot: "ASAP",
      },
      fakeGateway()
    );

    expect(result.ok).toBe(false);
    expect(result.error).toContain("option");
  });
});

describe("post-collection ratings", () => {
  it("rates a collected order and updates instead of duplicating", async () => {
    const vendor = await createTestVendor();
    const { order } = await createTestOrder({
      vendorId: vendor.id,
      status: "COLLECTED",
    });

    const first = await rateCollectedOrder(order.reference, {
      stars: 5,
      comment: "Fresh and hot.",
    });
    expect(first.stars).toBe(5);

    const second = await rateCollectedOrder(order.reference, { stars: 4 });
    expect(second.stars).toBe(4);
    expect(second.comment).toBeNull();

    const rows = await getDb().rating.findMany({ where: { orderId: order.id } });
    expect(rows).toHaveLength(1);
  });

  it("refuses to rate an order that has not been collected", async () => {
    const vendor = await createTestVendor();
    const { order } = await createTestOrder({ vendorId: vendor.id, status: "PAID" });

    await expect(
      rateCollectedOrder(order.reference, { stars: 5 })
    ).rejects.toMatchObject({ status: 409 });
  });
});
