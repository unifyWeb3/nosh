import { beforeEach, describe, expect, it } from "vitest";
import { getDb } from "@/lib/db";
import {
  DELIVERY_CODE_LOCK_MS,
  DELIVERY_CODE_MAX_FAILURES,
  failDeliveryBeforePickup,
  markDeliveryDelivered,
  markDeliveryPickedUp,
  switchDeliveryOrderToPickup,
  takeDeliveryJob,
} from "@/lib/delivery";
import { collectOrderByCode } from "@/lib/order-actions";
import { orderInclude } from "@/lib/order-queries";
import { serializeOrder } from "@/lib/order-view";
import { createOrderWithCheckout } from "@/lib/orders";
import { runPayouts, runRiderPayouts } from "@/lib/payouts";
import { refundOrder } from "@/lib/refunds";
import {
  createTestOrder,
  createTestRider,
  createTestVendor,
  createTestZone,
  fakeGateway,
  makeRefundResult,
  resetDb,
} from "./helpers";

beforeEach(async () => {
  await resetDb();
});

describe("delivery checkout", () => {
  it("charges food, platform fee and delivery in one Novac amount", async () => {
    const vendor = await createTestVendor();
    const zone = await createTestZone({
      vendorId: vendor.id,
      name: "Moremi Hall",
      feeKobo: 30_000,
    });
    let checkedOutAmountKobo: number | null = null;

    const result = await createOrderWithCheckout(
      {
        vendorSlug: vendor.slug,
        items: [
          {
            menuItemId: vendor.menuItems[0].id,
            quantity: 1,
            modifierIds: [],
          },
        ],
        customerName: "Ada Obi",
        customerPhone: "08035550011",
        customerEmail: "ada@example.com",
        pickupSlot: "ASAP",
        fulfilment: "DELIVERY",
        deliveryZoneId: zone.id,
        deliveryLandmark: "Moremi Hall, Block C, Room 12",
      },
      fakeGateway({
        initiateCheckout: async (input) => {
          checkedOutAmountKobo = input.amountKobo;
          return {
            ok: true,
            httpStatus: 200,
            keyKind: "public",
            message: "ok",
            error: null,
            raw: {},
            paymentRedirectUrl: "https://checkout.novacpayment.com/abc",
            transactionReference: "NOSH-TEST-REFERENCE",
          };
        },
      })
    );

    expect(result.ok).toBe(true);
    const order = await getDb().order.findUniqueOrThrow({
      where: { reference: result.orderReference! },
    });
    expect(order.fulfilment).toBe("DELIVERY");
    expect(order.deliveryFeeKobo).toBe(30_000);
    expect(order.deliveryZoneName).toBe("Moremi Hall");
    expect(order.deliveryCode).toMatch(/^\d{4}$/);
    expect(order.totalKobo).toBe(
      order.subtotalKobo + order.platformFeeKobo + order.deliveryFeeKobo
    );
    expect(checkedOutAmountKobo).toBe(order.totalKobo);
    const payment = await getDb().payment.findUniqueOrThrow({
      where: { orderId: order.id },
    });
    expect(payment.amountKobo).toBe(order.totalKobo);
  });

  it("refuses delivery without a zone or a landmark", async () => {
    const vendor = await createTestVendor();
    const noZone = await createOrderWithCheckout(
      {
        vendorSlug: vendor.slug,
        items: [
          {
            menuItemId: vendor.menuItems[0].id,
            quantity: 1,
            modifierIds: [],
          },
        ],
        customerName: "Ada Obi",
        customerPhone: "08035550012",
        customerEmail: "ada@example.com",
        pickupSlot: "ASAP",
        fulfilment: "DELIVERY",
      },
      fakeGateway()
    );
    expect(noZone.ok).toBe(false);
    expect(noZone.error).toContain("delivery zone");

    const zone = await createTestZone({ feeKobo: 30_000 });
    const noLandmark = await createOrderWithCheckout(
      {
        vendorSlug: vendor.slug,
        items: [
          {
            menuItemId: vendor.menuItems[0].id,
            quantity: 1,
            modifierIds: [],
          },
        ],
        customerName: "Ada Obi",
        customerPhone: "08035550013",
        customerEmail: "ada@example.com",
        pickupSlot: "ASAP",
        fulfilment: "DELIVERY",
        deliveryZoneId: zone.id,
      },
      fakeGateway()
    );
    expect(noLandmark.ok).toBe(false);
    expect(noLandmark.error).toContain("landmark");
  });
});

describe("rider jobs", () => {
  it("lets only one of two riders take the same job", async () => {
    const vendor = await createTestVendor();
    const [first, second] = await Promise.all([
      createTestRider({ name: "Rider One" }),
      createTestRider({ name: "Rider Two" }),
    ]);
    const { order } = await createTestOrder({
      vendorId: vendor.id,
      status: "READY",
      fulfilment: "DELIVERY",
    });

    const attempts = await Promise.allSettled([
      takeDeliveryJob(first.id, order.id),
      takeDeliveryJob(second.id, order.id),
    ]);

    const fulfilled = attempts.filter((attempt) => attempt.status === "fulfilled");
    const rejected = attempts.filter((attempt) => attempt.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect((rejected[0] as PromiseRejectedResult).reason).toMatchObject({
      code: "JOB_TAKEN",
    });

    const fresh = await getDb().order.findUniqueOrThrow({
      where: { id: order.id },
    });
    expect(fresh.status).toBe("ASSIGNED");
    expect([first.id, second.id]).toContain(fresh.riderId);
    expect(fresh.assignedAt).not.toBeNull();
  });

  it("uses the kitchen pickup code to pick up, never the delivery code", async () => {
    const vendor = await createTestVendor();
    const rider = await createTestRider();
    const { order } = await createTestOrder({
      vendorId: vendor.id,
      status: "ASSIGNED",
      fulfilment: "DELIVERY",
      deliveryCode: "4321",
      riderId: rider.id,
    });

    await expect(
      markDeliveryPickedUp(rider.id, order.id, "4321")
    ).rejects.toMatchObject({ code: "BAD_CODE" });

    const pickedUp = await markDeliveryPickedUp(
      rider.id,
      order.id,
      order.pickupCode
    );
    expect(pickedUp.status).toBe("PICKED_UP");
    expect(pickedUp.deliveredAt).toBeNull();
  });

  it("rejects a wrong delivery code and only delivers with the student code", async () => {
    const vendor = await createTestVendor();
    const rider = await createTestRider();
    const { order } = await createTestOrder({
      vendorId: vendor.id,
      status: "PICKED_UP",
      fulfilment: "DELIVERY",
      deliveryCode: "4321",
      riderId: rider.id,
    });

    await expect(
      markDeliveryDelivered(rider.id, order.id, "0000")
    ).rejects.toMatchObject({ code: "BAD_CODE" });
    const stillOut = await getDb().order.findUniqueOrThrow({
      where: { id: order.id },
    });
    expect(stillOut.status).toBe("PICKED_UP");
    expect(stillOut.deliveredAt).toBeNull();

    const delivered = await markDeliveryDelivered(rider.id, order.id, "4321");
    expect(delivered.status).toBe("DELIVERED");
    expect(delivered.deliveredAt).not.toBeNull();
    expect(delivered.customerPhone).toBeNull();
  });

  it("locks the job after too many wrong delivery codes, even for the right code", async () => {
    const vendor = await createTestVendor();
    const rider = await createTestRider();
    const { order } = await createTestOrder({
      vendorId: vendor.id,
      status: "PICKED_UP",
      fulfilment: "DELIVERY",
      deliveryCode: "4321",
      riderId: rider.id,
    });
    const start = new Date("2026-12-14T12:00:00.000Z");

    for (let attempt = 1; attempt < DELIVERY_CODE_MAX_FAILURES; attempt += 1) {
      await expect(
        markDeliveryDelivered(rider.id, order.id, `000${attempt}`, start)
      ).rejects.toMatchObject({ code: "BAD_CODE" });
    }
    const counted = await getDb().order.findUniqueOrThrow({ where: { id: order.id } });
    expect(counted.deliveryCodeFailures).toBe(DELIVERY_CODE_MAX_FAILURES - 1);

    // The last allowed miss starts the lock.
    await expect(
      markDeliveryDelivered(rider.id, order.id, "9999", start)
    ).rejects.toMatchObject({ code: "CODE_LOCKED", status: 429 });

    // While locked, even the correct code is refused, so guessing gains nothing.
    const duringLock = new Date(start.getTime() + DELIVERY_CODE_LOCK_MS - 60_000);
    await expect(
      markDeliveryDelivered(rider.id, order.id, "4321", duringLock)
    ).rejects.toMatchObject({ code: "CODE_LOCKED" });
    const locked = await getDb().order.findUniqueOrThrow({ where: { id: order.id } });
    expect(locked.status).toBe("PICKED_UP");
    expect(locked.deliveredAt).toBeNull();

    // After the lock passes, the right code completes the delivery and resets the counter.
    const afterLock = new Date(start.getTime() + DELIVERY_CODE_LOCK_MS + 1_000);
    const delivered = await markDeliveryDelivered(rider.id, order.id, "4321", afterLock);
    expect(delivered.status).toBe("DELIVERED");
    const done = await getDb().order.findUniqueOrThrow({ where: { id: order.id } });
    expect(done.deliveryCodeFailures).toBe(0);
    expect(done.deliveryCodeLockedUntil).toBeNull();
  });

  it("does not count wrong codes from a rider who does not hold the job", async () => {
    const vendor = await createTestVendor();
    const rider = await createTestRider();
    const other = await createTestRider();
    const { order } = await createTestOrder({
      vendorId: vendor.id,
      status: "PICKED_UP",
      fulfilment: "DELIVERY",
      deliveryCode: "4321",
      riderId: rider.id,
    });
    await expect(
      markDeliveryDelivered(other.id, order.id, "0000")
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    const untouched = await getDb().order.findUniqueOrThrow({ where: { id: order.id } });
    expect(untouched.deliveryCodeFailures).toBe(0);
  });

  it("does not let the kitchen collect a delivery order with a pickup code", async () => {
    const vendor = await createTestVendor();
    const { order } = await createTestOrder({
      vendorId: vendor.id,
      status: "READY",
      fulfilment: "DELIVERY",
    });
    await expect(
      collectOrderByCode(vendor.id, order.pickupCode)
    ).rejects.toMatchObject({ code: "BAD_CODE" });
  });
});

describe("delivery code visibility", () => {
  it("hides the student delivery code from the kitchen view", async () => {
    const vendor = await createTestVendor();
    const { order } = await createTestOrder({
      vendorId: vendor.id,
      status: "READY",
      fulfilment: "DELIVERY",
      deliveryCode: "4321",
    });
    const full = await getDb().order.findUniqueOrThrow({
      where: { id: order.id },
      include: orderInclude,
    });

    expect(
      serializeOrder(full, { includeDeliveryCode: false }).deliveryCode
    ).toBeNull();
    expect(serializeOrder(full).deliveryCode).toBe("4321");
  });
});

describe("delivery refunds", () => {
  it("switches to pickup and refunds only the delivery fee", async () => {
    const vendor = await createTestVendor();
    const { order, payment } = await createTestOrder({
      vendorId: vendor.id,
      status: "READY",
      fulfilment: "DELIVERY",
      deliveryFeeKobo: 30_000,
    });
    let refundedKobo: number | null = null;

    const result = await switchDeliveryOrderToPickup(order.id, {
      gateway: fakeGateway({
        partialRefund: async (input) => {
          refundedKobo = input.amountKobo;
          return makeRefundResult({ amountKobo: 30_000 });
        },
      }),
    });

    expect(result.ok).toBe(true);
    expect(result.refundStatus).toBe("SUCCESSFUL");
    expect(refundedKobo).toBe(30_000);

    const fresh = await getDb().order.findUniqueOrThrow({
      where: { id: order.id },
    });
    const freshPayment = await getDb().payment.findUniqueOrThrow({
      where: { id: payment.id },
    });
    const refund = await getDb().refund.findFirstOrThrow({
      where: { paymentId: payment.id },
    });
    expect(fresh.fulfilment).toBe("PICKUP");
    expect(fresh.deliveryFeeRefundedKobo).toBe(30_000);
    expect(fresh.totalKobo).toBe(280_000);
    expect(freshPayment.status).toBe("SUCCESSFUL");
    expect(refund.kind).toBe("PARTIAL");
    expect(refund.amountKobo).toBe(30_000);
    expect(refund.status).toBe("SUCCESSFUL");
  });

  it("refunds the full order when delivery fails before pickup", async () => {
    const vendor = await createTestVendor();
    const rider = await createTestRider();
    const { order, payment } = await createTestOrder({
      vendorId: vendor.id,
      status: "ASSIGNED",
      fulfilment: "DELIVERY",
      deliveryFeeKobo: 30_000,
      riderId: rider.id,
    });
    const result = await failDeliveryBeforePickup(order.id, {
      reason: "Rider could not reach the kitchen",
      gateway: fakeGateway({
        refund: async () => makeRefundResult({ amountKobo: 280_000 }),
      }),
    });

    expect(result.ok).toBe(true);
    const fresh = await getDb().order.findUniqueOrThrow({
      where: { id: order.id },
    });
    const freshPayment = await getDb().payment.findUniqueOrThrow({
      where: { id: payment.id },
    });
    const refund = await getDb().refund.findFirstOrThrow({
      where: { paymentId: payment.id },
    });
    expect(refund.amountKobo).toBe(280_000);
    expect(fresh.status).toBe("REFUNDED");
    expect(fresh.deliveryFailedAt).not.toBeNull();
    expect(freshPayment.status).toBe("REFUNDED");
  });

  it("refuses a post-pickup failure refund", async () => {
    const vendor = await createTestVendor();
    const rider = await createTestRider();
    const { order } = await createTestOrder({
      vendorId: vendor.id,
      status: "PICKED_UP",
      fulfilment: "DELIVERY",
      riderId: rider.id,
    });
    await expect(
      failDeliveryBeforePickup(order.id, {
        gateway: fakeGateway({ refund: async () => makeRefundResult() }),
      })
    ).rejects.toMatchObject({ code: "INVALID_STATE" });
    const refused = await refundOrder(order.id, {
      source: "ADMIN",
      gateway: fakeGateway({ refund: async () => makeRefundResult() }),
    });
    expect(refused.ok).toBe(false);
    expect(refused.error).toContain("only paid or active orders");
  });
});

describe("delivery settlements", () => {
  it("pays the rider the delivery fees and the kitchen the food subtotal", async () => {
    const vendor = await createTestVendor();
    const rider = await createTestRider({ name: "Rider Payout" });
    await createTestOrder({
      vendorId: vendor.id,
      status: "DELIVERED",
      fulfilment: "DELIVERY",
      deliveryFeeKobo: 30_000,
      riderId: rider.id,
    });
    await createTestOrder({
      vendorId: vendor.id,
      status: "DELIVERED",
      fulfilment: "DELIVERY",
      deliveryFeeKobo: 50_000,
      riderId: rider.id,
    });

    const riderRun = await runRiderPayouts({ gateway: fakeGateway() });
    expect(riderRun.ok).toBe(true);
    const riderResult = riderRun.results.find(
      (row) => row.riderId === rider.id
    );
    expect(riderResult?.amountKobo).toBe(80_000);
    expect(riderResult?.orderCount).toBe(2);
    expect(riderResult?.status).toBe("SUCCESSFUL");

    const riderPayout = await getDb().riderPayout.findFirstOrThrow({
      where: { riderId: rider.id },
    });
    expect(riderPayout.amountKobo).toBe(80_000);
    expect(riderPayout.orderIds).toHaveLength(2);
    expect(
      await getDb().order.count({
        where: { riderId: rider.id, riderPayoutId: riderPayout.id },
      })
    ).toBe(2);

    const vendorRun = await runPayouts({ gateway: fakeGateway() });
    expect(vendorRun.ok).toBe(true);
    const vendorResult = vendorRun.results.find(
      (row) => row.vendorId === vendor.id
    );
    expect(vendorResult?.amountKobo).toBe(490_000);
    expect(vendorResult?.orderCount).toBe(2);
  });

  it("leaves rider earnings unpaid when the rider has no bank details", async () => {
    const vendor = await createTestVendor();
    const rider = await createTestRider({ withBank: false });
    await createTestOrder({
      vendorId: vendor.id,
      status: "DELIVERED",
      fulfilment: "DELIVERY",
      deliveryFeeKobo: 30_000,
      riderId: rider.id,
    });

    const run = await runRiderPayouts({ gateway: fakeGateway() });
    const result = run.results.find((row) => row.riderId === rider.id);
    expect(result?.amountKobo).toBe(0);
    expect(result?.error).toContain("bank details");
    expect(await getDb().riderPayout.count()).toBe(0);
  });
});
