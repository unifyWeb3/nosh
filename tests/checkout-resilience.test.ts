import { beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "@/lib/db";
import { isAllowedNovacCheckoutUrl } from "@/lib/novac";
import { createOrderWithCheckout } from "@/lib/orders";
import { createTestVendor, fakeGateway, resetDb } from "./helpers";

const baseInput = (vendorSlug: string, menuItemId: string) => ({
  vendorSlug,
  items: [{ menuItemId, quantity: 1, modifierIds: [] }],
  customerName: "Ada Obi",
  customerPhone: "08012345678",
  customerEmail: "ada@example.com",
  pickupSlot: "ASAP",
});

describe("checkout redirect safety", () => {
  it("accepts https on Novac hosts and subdomains", () => {
    expect(isAllowedNovacCheckoutUrl("https://checkout.novacpayment.com/pay/1")).toBe(true);
    expect(isAllowedNovacCheckoutUrl("https://novacpayment.com/pay/1")).toBe(true);
  });

  it("rejects other hosts, lookalikes and plain http", () => {
    expect(isAllowedNovacCheckoutUrl("https://evil.example/pay")).toBe(false);
    expect(isAllowedNovacCheckoutUrl("https://novacpayment.com.evil.example/pay")).toBe(false);
    expect(isAllowedNovacCheckoutUrl("https://notnovacpayment.com/pay")).toBe(false);
    expect(isAllowedNovacCheckoutUrl("http://checkout.novacpayment.com/pay")).toBe(false);
    expect(isAllowedNovacCheckoutUrl(null)).toBe(false);
  });
});

describe("order creation resilience", () => {
  beforeEach(async () => {
    await resetDb();
  });

  it("creates one order and one checkout for a double submit", async () => {
    const vendor = await createTestVendor();
    const input = {
      ...baseInput(vendor.slug, vendor.menuItems[0].id),
      idempotencyKey: "tap-2f6e6d0a-6f5d-4f0b-9a3d-0f6c1a1c9b11",
    };
    const first = await createOrderWithCheckout(input, fakeGateway());
    const second = await createOrderWithCheckout(input, fakeGateway());

    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    expect(second.orderReference).toBe(first.orderReference);
    expect(second.paymentRedirectUrl).toBe(first.paymentRedirectUrl);
    expect(await getDb().order.count()).toBe(1);
    expect(await getDb().payment.count()).toBe(1);
  });

  it("does not create a second order when the tap races the first request", async () => {
    const vendor = await createTestVendor();
    const input = {
      ...baseInput(vendor.slug, vendor.menuItems[0].id),
      idempotencyKey: "tap-race-4d8e0a55-2e1a-4c1d-8f1b-1b2c3d4e5f60",
    };
    const results = await Promise.all([
      createOrderWithCheckout(input, fakeGateway()),
      createOrderWithCheckout(input, fakeGateway()),
    ]);
    expect(results.some((result) => result.ok)).toBe(true);
    const references = new Set(
      results.map((result) => result.orderReference).filter(Boolean)
    );
    expect(references.size).toBe(1);
    expect(await getDb().order.count()).toBe(1);
  });

  it("rejects a redirect that is not on a Novac checkout host", async () => {
    const vendor = await createTestVendor();
    const gateway = fakeGateway({
      initiateCheckout: vi.fn(async () => ({
        ok: true,
        httpStatus: 200,
        keyKind: "public" as const,
        message: "ok",
        error: null,
        raw: {},
        paymentRedirectUrl: "https://evil.example/steal",
        transactionReference: "NOSH-TEST-REFERENCE",
      })),
    });
    const result = await createOrderWithCheckout(
      baseInput(vendor.slug, vendor.menuItems[0].id),
      gateway
    );
    expect(result.ok).toBe(false);
    expect(result.paymentRedirectUrl).toBeNull();
    expect(result.error).toContain("unsafe checkout link");
    const payment = await getDb().payment.findFirstOrThrow();
    expect(payment.status).toBe("FAILED");
    expect(payment.redirectUrl).toBeNull();
  });
});
