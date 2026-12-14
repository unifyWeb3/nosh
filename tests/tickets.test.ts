import { beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "@/lib/db";
import { syncPaymentFromNovac } from "@/lib/payments";
import { acceptOrder, collectOrderByCode } from "@/lib/order-actions";
import { createOrderWithCheckout } from "@/lib/orders";
import { expireUnusedTickets } from "@/lib/tickets";
import { ticketValidUntil } from "@/lib/order-policy";
import {
  createTestOrder,
  createTestVendor,
  fakeGateway,
  makeVerify,
  resetDb,
} from "./helpers";

beforeEach(async () => {
  await resetDb();
  vi.unstubAllEnvs();
  vi.stubEnv("FEATURE_TICKETS", "true");
});

const lines = (vendor: { menuItems: Array<{ id: string }> }) => [
  { menuItemId: vendor.menuItems[0].id, quantity: 1, modifierIds: [] },
];

async function payTicket(vendorId: string) {
  const { order, payment } = await createTestOrder({ vendorId });
  const gateway = fakeGateway({
    verifyTransaction: async () =>
      makeVerify({
        reference: payment.reference,
        amountKobo: 250_000,
        currency: "NGN",
      }),
  });
  await syncPaymentFromNovac(payment.reference, { source: "VERIFY", gateway });
  return { order, payment };
}

describe("shuttle tickets", () => {
  it("auto-accepts on PAID and boards with the ticket code", async () => {
    const vendor = await createTestVendor({ kind: "TRANSPORT" });
    const { order } = await payTicket(vendor.id);

    const issued = await getDb().order.findUniqueOrThrow({ where: { id: order.id } });
    expect(issued.status).toBe("ACCEPTED");
    expect(issued.paidAt).not.toBeNull();
    expect(issued.acceptedAt).not.toBeNull();

    // Manual accept is refused for tickets.
    await expect(acceptOrder(vendor.id, order.id)).rejects.toMatchObject({
      code: "INVALID_STATE",
    });

    const boarded = await collectOrderByCode(vendor.id, issued.pickupCode);
    expect(boarded.status).toBe("COLLECTED");
    await expect(
      collectOrderByCode(vendor.id, issued.pickupCode)
    ).rejects.toMatchObject({ code: "BAD_CODE" });
  });

  it("expires an unused ticket at the end of the day and refunds it", async () => {
    const vendor = await createTestVendor({ kind: "TRANSPORT" });
    const { order } = await payTicket(vendor.id);
    const paid = await getDb().order.findUniqueOrThrow({ where: { id: order.id } });

    const before = new Date(ticketValidUntil(paid.paidAt!).getTime() - 60_000);
    expect(await expireUnusedTickets({ now: before })).toHaveLength(0);

    const after = new Date(ticketValidUntil(paid.paidAt!).getTime() + 60_000);
    const expired = await expireUnusedTickets({
      now: after,
      gateway: fakeGateway(),
    });
    expect(expired).toEqual([order.id]);

    const fresh = await getDb().order.findUniqueOrThrow({
      where: { id: order.id },
      include: { payment: { include: { refunds: true } } },
    });
    expect(fresh.status).toBe("REFUNDED");
    expect(fresh.expiredAt).not.toBeNull();
    expect(fresh.payment!.refunds).toHaveLength(1);
    expect(fresh.payment!.refunds[0].amountKobo).toBe(250_000);

    // A second run does nothing.
    expect(await expireUnusedTickets({ now: after })).toHaveLength(0);
  });

  it("never expires a boarded ticket", async () => {
    const vendor = await createTestVendor({ kind: "TRANSPORT" });
    const { order } = await payTicket(vendor.id);
    const paid = await getDb().order.findUniqueOrThrow({ where: { id: order.id } });
    await collectOrderByCode(vendor.id, paid.pickupCode);

    const after = new Date(ticketValidUntil(paid.paidAt!).getTime() + 60_000);
    expect(await expireUnusedTickets({ now: after })).toHaveLength(0);
    const fresh = await getDb().order.findUniqueOrThrow({ where: { id: order.id } });
    expect(fresh.status).toBe("COLLECTED");
  });

  it("keeps kitchens unchanged: PAID waits for acceptance and is never ticket-expired", async () => {
    const kitchen = await createTestVendor();
    const { order } = await payTicket(kitchen.id);
    const paid = await getDb().order.findUniqueOrThrow({ where: { id: order.id } });
    expect(paid.status).toBe("PAID");

    const later = new Date(paid.paidAt!.getTime() + 48 * 60 * 60 * 1000);
    expect(await expireUnusedTickets({ now: later })).toHaveLength(0);
    expect(await acceptOrder(kitchen.id, order.id)).toMatchObject({
      status: "ACCEPTED",
    });
  });

  it("refuses ticket checkout while the flag is off", async () => {
    vi.stubEnv("FEATURE_TICKETS", "false");
    const vendor = await createTestVendor({ kind: "TRANSPORT" });
    const result = await createOrderWithCheckout(
      {
        vendorSlug: vendor.slug,
        items: lines(vendor),
        customerName: "Ada Obi",
        customerPhone: "08035550101",
        customerEmail: "ada@example.com",
        pickupSlot: "ASAP",
      },
      fakeGateway()
    );
    expect(result.ok).toBe(false);
    expect(result.error).toContain("paused");
  });

  it("creates a ticket order with the flag on and rejects delivery", async () => {
    const vendor = await createTestVendor({ kind: "TRANSPORT" });
    const base = {
      vendorSlug: vendor.slug,
      items: lines(vendor),
      customerName: "Ada Obi",
      customerPhone: "08035550102",
      customerEmail: "ada@example.com",
      pickupSlot: "ASAP",
    };
    const delivery = await createOrderWithCheckout(
      { ...base, fulfilment: "DELIVERY" },
      fakeGateway()
    );
    expect(delivery.ok).toBe(false);

    const ok = await createOrderWithCheckout(base, fakeGateway());
    expect(ok.ok).toBe(true);
    const order = await getDb().order.findUniqueOrThrow({
      where: { reference: ok.orderReference! },
    });
    expect(order.pickupSlot).toBe("Today");
    expect(order.fulfilment).toBe("PICKUP");
  });
});
