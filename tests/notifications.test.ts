import { beforeEach, describe, expect, it } from "vitest";
import { getDb } from "@/lib/db";
import { acceptOrder, markOrderReady } from "@/lib/order-actions";
import {
  buildNotificationCopy,
  buildOrderUpdateMessage,
  buildSmsLink,
  buildWhatsAppLink,
  normalizePhoneNumber,
  pickupLabel,
} from "@/lib/notification-copy";
import {
  processPendingNotifications,
  queueOrderNotification,
  type NotificationProvider,
} from "@/lib/notifications";
import { syncPaymentFromNovac } from "@/lib/payments";
import { createTestOrder, createTestVendor, fakeGateway, makeVerify, resetDb } from "./helpers";

const snapshot = {
  reference: "NOSH-MAMAPUT-TEST1234",
  vendorName: "Mama Put Kitchen",
  customerName: "Ada Obi",
  pickupCode: "7KD9AM",
  pickupSlot: "ASAP",
  totalKobo: 250_000,
  items: [{ name: "Jollof rice", quantity: 2 }],
};

function fakeProvider(
  overrides: Partial<NotificationProvider> = {}
): NotificationProvider {
  return {
    sendEmail: async () => ({
      status: "SENT",
      provider: "test-resend",
      providerMessageId: "email_123",
    }),
    sendWhatsApp: async () => ({
      status: "SENT",
      provider: "test-whatsapp",
      providerMessageId: "wamid_123",
    }),
    sendSms: async () => ({
      status: "SENT",
      provider: "test-termii",
      providerMessageId: "sms_123",
    }),
    ...overrides,
  };
}

describe("notification copy and links", () => {
  it("normalizes Nigerian phone numbers for WhatsApp/SMS APIs", () => {
    expect(normalizePhoneNumber("08012345678")).toBe("2348012345678");
    expect(normalizePhoneNumber("+234 801 234 5678")).toBe("2348012345678");
    expect(normalizePhoneNumber("8012345678")).toBe("2348012345678");
    expect(normalizePhoneNumber("2348012345678")).toBe("2348012345678");
  });

  it("builds free WhatsApp and SMS deep links", () => {
    const message = buildOrderUpdateMessage(
      { ...snapshot, status: "READY" },
      "https://nosh.example.com"
    );
    expect(message).toContain("ready for pickup");
    expect(message).toContain("Pickup code: 7KD9AM");
    expect(buildWhatsAppLink("08012345678", message)).toContain(
      "https://wa.me/2348012345678?text="
    );
    expect(buildSmsLink("08012345678", message)).toContain("sms:08012345678?&body=");
  });

  it("builds a branded HTML ticket with summary, code block, notes and CTA", () => {
    const rich = buildNotificationCopy(
      {
        ...snapshot,
        prepMinutes: 15,
        subtotalKobo: 245_000,
        platformFeeKobo: 5_000,
        specialInstructions: "No pepper, protein packed separately.",
        items: [
          {
            name: "Jollof rice & chicken",
            quantity: 1,
            priceKobo: 250_000,
            modifiers: [{ name: "Extra protein", priceKobo: 70_000 }],
          },
        ],
      },
      "READY",
      { appUrl: "https://nosh.example.com" }
    );

    expect(rich.subject).toBe("Ready for pickup · Mama Put Kitchen");
    expect(rich.html).toContain("PICKUP CODE");
    expect(rich.html).toContain("7KD9AM");
    expect(rich.html).toContain("Extra protein (+₦700)");
    expect(rich.html).toContain("No pepper, protein packed separately.");
    expect(rich.html).toContain("View pickup code");
    expect(rich.html).toContain("https://nosh.example.com/o/NOSH-MAMAPUT-TEST1234");
    expect(rich.text).toContain("ORDER SUMMARY");
    expect(rich.text).toContain("Platform fee: ₦50");
    expect(rich.text).not.toContain("<script");
  });

  it("labels ASAP with the kitchen prep estimate, never a vague hour", () => {
    expect(pickupLabel("ASAP", 15)).toContain("15 minutes");
    expect(pickupLabel("ASAP", 15)).not.toContain("1 hour");
    expect(pickupLabel("In 30 minutes", 15)).toBe("In 30 minutes");
  });

  it("builds event copy with tracking link and pickup code where relevant", () => {
    const ready = buildNotificationCopy(snapshot, "READY", {
      appUrl: "https://nosh.example.com",
    });
    expect(ready.subject).toContain("Ready for pickup");
    expect(ready.text).toContain("Pickup code: 7KD9AM");
    expect(ready.text).toContain(
      "https://nosh.example.com/o/NOSH-MAMAPUT-TEST1234"
    );

    const failed = buildNotificationCopy(snapshot, "PAYMENT_FAILED", {
      appUrl: "https://nosh.example.com",
    });
    expect(failed.text).not.toContain("Pickup code:");
  });
});

describe("notification outbox", () => {
  beforeEach(async () => {
    await resetDb();
  });

  it("queues once per channel and dispatches through the provider", async () => {
    const vendor = await createTestVendor();
    const { order } = await createTestOrder({ vendorId: vendor.id, status: "PAID" });

    const first = await queueOrderNotification(order.id, "PAID", {
      channels: ["EMAIL", "WHATSAPP", "SMS"],
      provider: fakeProvider(),
    });
    const second = await queueOrderNotification(order.id, "PAID", {
      channels: ["EMAIL", "WHATSAPP", "SMS"],
      provider: fakeProvider(),
    });

    expect(first).toHaveLength(3);
    expect(second.map((row) => row.id)).toEqual(first.map((row) => row.id));

    const rows = await getDb().notification.findMany({
      where: { orderId: order.id },
      orderBy: { channel: "asc" },
    });
    expect(rows).toHaveLength(3);
    expect(rows.every((row) => row.status === "SENT")).toBe(true);
    expect(rows.every((row) => row.attempts === 1)).toBe(true);
    expect(rows.find((row) => row.channel === "WHATSAPP")?.recipient).toBe(
      "2348012345678"
    );
    expect(rows.find((row) => row.channel === "EMAIL")?.recipient).toBe(
      "ada@example.com"
    );
  });

  it("records SIMULATED when no provider is configured", async () => {
    const vendor = await createTestVendor();
    const { order } = await createTestOrder({ vendorId: vendor.id, status: "PAID" });

    await queueOrderNotification(order.id, "ACCEPTED", {
      channels: ["EMAIL"],
      provider: {
        sendEmail: async () => ({
          status: "SIMULATED",
          provider: "none (Resend not configured)",
          error: "Email provider is not configured; message stored for audit.",
        }),
        sendWhatsApp: async () => fakeProvider().sendWhatsApp({ to: "", body: "" }),
        sendSms: async () => fakeProvider().sendSms({ to: "", body: "" }),
      },
    });

    const row = await getDb().notification.findFirstOrThrow({
      where: { orderId: order.id, channel: "EMAIL" },
    });
    expect(row.status).toBe("SIMULATED");
    expect(row.provider).toContain("not configured");
  });

  it("retries a failed row through the lazy processor", async () => {
    const vendor = await createTestVendor();
    const { order } = await createTestOrder({ vendorId: vendor.id, status: "PAID" });

    await queueOrderNotification(order.id, "READY", {
      channels: ["EMAIL"],
      dispatch: false,
    });

    const first = await processPendingNotifications({
      provider: fakeProvider({
        sendEmail: async () => ({
          status: "FAILED",
          provider: "resend",
          error: "Resend HTTP 500",
        }),
      }),
    });
    expect(first).toHaveLength(1);
    expect(
      (await getDb().notification.findFirstOrThrow({ where: { orderId: order.id } }))
        .status
    ).toBe("FAILED");

    const second = await processPendingNotifications({
      provider: fakeProvider(),
    });
    expect(second).toHaveLength(1);
    const row = await getDb().notification.findFirstOrThrow({
      where: { orderId: order.id },
    });
    expect(row.status).toBe("SENT");
    expect(row.attempts).toBe(2);
  });

  it("queues PAID, ACCEPTED and READY notifications from real transitions", async () => {
    const vendor = await createTestVendor();
    const { order, payment } = await createTestOrder({ vendorId: vendor.id });

    await syncPaymentFromNovac(payment.reference, {
      source: "VERIFY",
      gateway: fakeGateway({
        verifyTransaction: async () =>
          makeVerify({ reference: payment.reference, amountKobo: 250_000 }),
      }),
    });
    await acceptOrder(vendor.id, order.id);
    await markOrderReady(vendor.id, order.id);

    const rows = await getDb().notification.findMany({
      where: { orderId: order.id },
      orderBy: { createdAt: "asc" },
    });
    expect(rows.map((row) => row.event)).toEqual(["PAID", "ACCEPTED", "READY"]);
    // Test env has no provider keys, so email rows are simulated, not lost.
    expect(rows.every((row) => row.channel === "EMAIL")).toBe(true);
    expect(rows.every((row) => row.status === "SIMULATED")).toBe(true);
  });
});
