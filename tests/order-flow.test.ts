import { beforeEach, describe, expect, it } from "vitest";
import { getDb } from "@/lib/db";
import {
  isCheckoutRedirectReturn,
  syncPaymentForOrderPoll,
  syncPaymentFromNovac,
} from "@/lib/payments";
import { processWebhookEvent, storeWebhookEvent } from "@/lib/webhooks";
import { acceptOrder, collectOrderByCode, markOrderReady } from "@/lib/order-actions";
import {
  createTestOrder,
  createTestVendor,
  fakeGateway,
  makeVerify,
  resetDb,
} from "./helpers";
import { nairaToKobo } from "@/lib/money";

beforeEach(async () => {
  await resetDb();
});

describe("verify-first payment flow", () => {
  it("marks payment and order PAID only after a matching Verify", async () => {
    const vendor = await createTestVendor();
    const { order, payment } = await createTestOrder({ vendorId: vendor.id });

    const gateway = fakeGateway({
      verifyTransaction: async () =>
        makeVerify({
          reference: payment.reference,
          amountKobo: 250_000,
          currency: "NGN",
        }),
    });

    const result = await syncPaymentFromNovac(payment.reference, {
      source: "VERIFY",
      gateway,
    });

    expect(result.changed).toBe(true);
    expect(result.status).toBe("SUCCESSFUL");

    const freshPayment = await getDb().payment.findUniqueOrThrow({
      where: { id: payment.id },
    });
    const freshOrder = await getDb().order.findUniqueOrThrow({
      where: { id: order.id },
    });
    expect(freshPayment.status).toBe("SUCCESSFUL");
    expect(freshPayment.verifiedAt).not.toBeNull();
    expect(freshOrder.status).toBe("PAID");
    expect(freshOrder.paidAt).not.toBeNull();

    const events = await getDb().paymentEvent.findMany({
      where: { paymentId: payment.id, toStatus: "SUCCESSFUL" },
    });
    expect(events).toHaveLength(1);
    expect(events[0].source).toBe("VERIFY");
  });

  it("leaves the order unpaid when Verify amount does not match", async () => {
    const vendor = await createTestVendor();
    const { order, payment } = await createTestOrder({ vendorId: vendor.id });

    // Wrong by 100x: Verify says ₦250,000 while the order is ₦2,500.
    const gateway = fakeGateway({
      verifyTransaction: async () =>
        makeVerify({
          reference: payment.reference,
          amountKobo: nairaToKobo(250_000),
          currency: "NGN",
        }),
    });

    const result = await syncPaymentFromNovac(payment.reference, {
      source: "VERIFY",
      gateway,
    });

    expect(result.changed).toBe(false);
    const freshPayment = await getDb().payment.findUniqueOrThrow({
      where: { id: payment.id },
    });
    const freshOrder = await getDb().order.findUniqueOrThrow({
      where: { id: order.id },
    });
    expect(freshPayment.status).toBe("INITIATED");
    expect(freshPayment.verifiedAt).toBeNull();
    expect(freshPayment.lastVerifyError).toContain("Amount mismatch");
    expect(freshOrder.status).toBe("AWAITING_PAYMENT");
    expect(freshOrder.paidAt).toBeNull();
  });

  it("leaves the order unpaid on a reference mismatch", async () => {
    const vendor = await createTestVendor();
    const { order, payment } = await createTestOrder({ vendorId: vendor.id });

    const gateway = fakeGateway({
      verifyTransaction: async () =>
        makeVerify({ reference: "NOSH-WRONG-REFERENCE", amountKobo: 250_000 }),
    });
    await syncPaymentFromNovac(payment.reference, {
      source: "VERIFY",
      gateway,
    });

    const freshOrder = await getDb().order.findUniqueOrThrow({
      where: { id: order.id },
    });
    const freshPayment = await getDb().payment.findUniqueOrThrow({
      where: { id: payment.id },
    });
    expect(freshOrder.status).toBe("AWAITING_PAYMENT");
    expect(freshPayment.status).toBe("INITIATED");
    expect(freshPayment.lastVerifyError).toContain("Reference mismatch");
  });

  it("keeps PENDING (never PAID) for test-mode successful with empty channel/card/transfer, then pays when evidence arrives", async () => {
    const vendor = await createTestVendor();
    const { order, payment } = await createTestOrder({ vendorId: vendor.id });

    // Novac test mode's initiated-but-unpaid response: status "successful"
    // with channel "", card.last4Digits "" and an empty transferDetail,
    // mapped here to nulls. Amount and reference match, so only the missing
    // payment evidence stands between this and PAID.
    const unpaidGateway = fakeGateway({
      verifyTransaction: async () =>
        makeVerify({
          reference: payment.reference,
          amountKobo: 250_000,
          currency: "NGN",
          status: "SUCCESSFUL",
          rawStatus: "successful",
          channel: null,
          cardLast4Digits: null,
          transferAccountNumber: null,
          hasPaymentEvidence: false,
          successfulWebhookReceived: false,
        }),
    });

    const result = await syncPaymentFromNovac(payment.reference, {
      source: "VERIFY",
      gateway: unpaidGateway,
    });

    expect(result.status).toBe("PENDING");
    expect(result.verify?.status).toBe("PENDING");
    expect(result.verify?.rawStatus).toBe("successful");

    const pendingPayment = await getDb().payment.findUniqueOrThrow({
      where: { id: payment.id },
    });
    const pendingOrder = await getDb().order.findUniqueOrThrow({
      where: { id: order.id },
    });
    expect(pendingPayment.status).toBe("PENDING");
    expect(pendingPayment.verifiedAt).toBeNull();
    expect(pendingPayment.lastVerifyError).toContain("no payment evidence");
    expect(pendingOrder.status).toBe("AWAITING_PAYMENT");
    expect(pendingOrder.paidAt).toBeNull();

    // Polling continues: a later Verify carrying real channel/card evidence
    // is the one that marks the order PAID.
    const paidGateway = fakeGateway({
      verifyTransaction: async () =>
        makeVerify({
          reference: payment.reference,
          amountKobo: 250_000,
          currency: "NGN",
          channel: "card",
          cardLast4Digits: "4242",
        }),
    });
    const paidResult = await syncPaymentFromNovac(payment.reference, {
      source: "POLL",
      gateway: paidGateway,
      force: true,
    });
    expect(paidResult.status).toBe("SUCCESSFUL");

    const freshOrder = await getDb().order.findUniqueOrThrow({
      where: { id: order.id },
    });
    const freshPayment = await getDb().payment.findUniqueOrThrow({
      where: { id: payment.id },
    });
    expect(freshPayment.status).toBe("SUCCESSFUL");
    expect(freshPayment.verifiedAt).not.toBeNull();
    expect(freshOrder.status).toBe("PAID");
    expect(freshOrder.paidAt).not.toBeNull();
  });

  it("counts a received successful webhook as payment evidence when Verify carries none", async () => {
    const vendor = await createTestVendor();
    const { order, payment } = await createTestOrder({ vendorId: vendor.id });

    await storeWebhookEvent({
      body: {
        notify: "transaction",
        notifyType: "successful",
        data: {
          transactionReference: payment.reference,
          status: "successful",
        },
      },
      sourceIp: "18.233.137.110",
      ipAllowed: true,
    });

    const gateway = fakeGateway({
      verifyTransaction: async () =>
        makeVerify({
          reference: payment.reference,
          amountKobo: 250_000,
          currency: "NGN",
          status: "SUCCESSFUL",
          rawStatus: "successful",
          channel: null,
          cardLast4Digits: null,
          transferAccountNumber: null,
          hasPaymentEvidence: false,
          successfulWebhookReceived: false,
        }),
    });

    const result = await syncPaymentFromNovac(payment.reference, {
      source: "VERIFY",
      gateway,
    });

    expect(result.status).toBe("SUCCESSFUL");
    expect(result.verify?.successfulWebhookReceived).toBe(true);

    const freshOrder = await getDb().order.findUniqueOrThrow({
      where: { id: order.id },
    });
    const freshPayment = await getDb().payment.findUniqueOrThrow({
      where: { id: payment.id },
    });
    expect(freshPayment.status).toBe("SUCCESSFUL");
    expect(freshOrder.status).toBe("PAID");
  });
});

describe("order poll verify gating", () => {
  it("recognises every Novac redirect-return form (including the mangled double-? one)", () => {
    const ref = "NOSH-MAMAPUT-ABC12345";
    expect(isCheckoutRedirectReturn({ source: "redirect" }, ref)).toBe(true);
    // Novac appends ?reference=... to a redirectUrl that already has
    // ?source=redirect, mangling the source value.
    expect(
      isCheckoutRedirectReturn(
        { source: `redirect?reference=${ref}` },
        ref
      )
    ).toBe(true);
    // Clean form now used by order creation: Novac appends its own params.
    expect(
      isCheckoutRedirectReturn(
        { reference: ref, status: "verification_pending" },
        ref
      )
    ).toBe(true);
    expect(isCheckoutRedirectReturn({}, ref)).toBe(false);
    expect(
      isCheckoutRedirectReturn({ reference: "NOSH-OTHER-REF", status: "successful" }, ref)
    ).toBe(false);
  });

  it("never calls Verify for an INITIATED payment with no redirect return and no webhook", async () => {
    const vendor = await createTestVendor();
    const { order, payment } = await createTestOrder({ vendorId: vendor.id });

    let verifyCalls = 0;
    const gateway = fakeGateway({
      verifyTransaction: async () => {
        verifyCalls += 1;
        return makeVerify({
          reference: payment.reference,
          amountKobo: 250_000,
          currency: "NGN",
        });
      },
    });

    const result = await syncPaymentForOrderPoll(payment.reference, {
      paymentStatus: payment.status,
      gateway,
    });

    expect(verifyCalls).toBe(0);
    expect(result.skipped).toBe(true);
    expect(result.verify).toBeNull();
    expect(result.reason).toContain("Not verifying before checkout returns");

    const freshPayment = await getDb().payment.findUniqueOrThrow({
      where: { id: payment.id },
    });
    const freshOrder = await getDb().order.findUniqueOrThrow({
      where: { id: order.id },
    });
    expect(freshPayment.status).toBe("INITIATED");
    expect(freshPayment.lastVerifyAt).toBeNull();
    expect(freshOrder.status).toBe("AWAITING_PAYMENT");
  });

  it("verifies on poll after the checkout redirect returns", async () => {
    const vendor = await createTestVendor();
    const { payment, order } = await createTestOrder({ vendorId: vendor.id });

    let verifyCalls = 0;
    const gateway = fakeGateway({
      verifyTransaction: async () => {
        verifyCalls += 1;
        return makeVerify({
          reference: payment.reference,
          amountKobo: 250_000,
          currency: "NGN",
        });
      },
    });

    const result = await syncPaymentForOrderPoll(payment.reference, {
      paymentStatus: payment.status,
      redirectSource: true,
      gateway,
    });

    expect(verifyCalls).toBe(1);
    expect(result.status).toBe("SUCCESSFUL");
    const freshOrder = await getDb().order.findUniqueOrThrow({
      where: { id: order.id },
    });
    expect(freshOrder.status).toBe("PAID");
  });

  it("keeps polling with Verify once the payment is PENDING (post-payment state)", async () => {
    const vendor = await createTestVendor();
    const { payment } = await createTestOrder({
      vendorId: vendor.id,
      paymentStatus: "PENDING",
    });

    let verifyCalls = 0;
    const gateway = fakeGateway({
      verifyTransaction: async () => {
        verifyCalls += 1;
        return makeVerify({
          reference: payment.reference,
          amountKobo: 250_000,
          currency: "NGN",
        });
      },
    });

    const result = await syncPaymentForOrderPoll(payment.reference, {
      paymentStatus: "PENDING",
      gateway,
    });

    expect(verifyCalls).toBe(1);
    expect(result.status).toBe("SUCCESSFUL");
  });

  it("verifies on poll once a successful webhook was received for an INITIATED payment", async () => {
    const vendor = await createTestVendor();
    const { order, payment } = await createTestOrder({ vendorId: vendor.id });

    await storeWebhookEvent({
      body: {
        notify: "transaction",
        notifyType: "successful",
        data: { transactionReference: payment.reference, status: "successful" },
      },
      sourceIp: "18.233.137.110",
      ipAllowed: true,
    });

    let verifyCalls = 0;
    const gateway = fakeGateway({
      verifyTransaction: async () => {
        verifyCalls += 1;
        return makeVerify({
          reference: payment.reference,
          amountKobo: 250_000,
          currency: "NGN",
          channel: null,
          cardLast4Digits: null,
          transferAccountNumber: null,
          hasPaymentEvidence: false,
        });
      },
    });

    const result = await syncPaymentForOrderPoll(payment.reference, {
      paymentStatus: "INITIATED",
      gateway,
    });

    expect(verifyCalls).toBe(1);
    expect(result.status).toBe("SUCCESSFUL");
    const freshOrder = await getDb().order.findUniqueOrThrow({
      where: { id: order.id },
    });
    expect(freshOrder.status).toBe("PAID");
  });
});

describe("webhook idempotency and ordering", () => {
  it("processes the same webhook twice without duplicating the transition", async () => {
    const vendor = await createTestVendor();
    const { payment, order } = await createTestOrder({ vendorId: vendor.id });
    const body = {
      notify: "transaction",
      notifyType: "successful",
      data: { transactionReference: payment.reference },
    };
    const gateway = fakeGateway({
      verifyTransaction: async () =>
        makeVerify({
          reference: payment.reference,
          amountKobo: 250_000,
          currency: "NGN",
        }),
    });

    const first = await storeWebhookEvent({
      body,
      sourceIp: "18.233.137.110",
      ipAllowed: true,
    });
    const second = await storeWebhookEvent({
      body,
      sourceIp: "18.233.137.110",
      ipAllowed: true,
    });

    const result1 = await processWebhookEvent(first, body, { gateway });
    const result2 = await processWebhookEvent(second, body, { gateway });

    expect(result1.changed).toBe(true);
    expect(result2.changed).toBe(false);

    const transitions = await getDb().paymentEvent.findMany({
      where: { paymentId: payment.id, toStatus: "SUCCESSFUL" },
    });
    expect(transitions).toHaveLength(1);

    const freshOrder = await getDb().order.findUniqueOrThrow({
      where: { id: order.id },
    });
    expect(freshOrder.status).toBe("PAID");

    const webhookRows = await getDb().webhookEvent.findMany();
    expect(webhookRows).toHaveLength(2);
    expect(webhookRows.every((row) => row.processedAt !== null)).toBe(true);
  });

  it("lets a later successful override failed (out-of-order retries)", async () => {
    const vendor = await createTestVendor();
    const { payment, order } = await createTestOrder({ vendorId: vendor.id });
    let calls = 0;
    const gateway = fakeGateway({
      verifyTransaction: async () => {
        calls += 1;
        return calls === 1
          ? makeVerify({
              status: "FAILED",
              rawStatus: "failed",
              reference: payment.reference,
              amountKobo: 250_000,
            })
          : makeVerify({
              status: "SUCCESSFUL",
              rawStatus: "successful",
              reference: payment.reference,
              amountKobo: 250_000,
            });
      },
    });

    const failedBody = {
      notify: "transaction",
      notifyType: "failed",
      data: { transactionReference: payment.reference },
    };
    const successBody = {
      notify: "transaction",
      notifyType: "successful",
      data: { transactionReference: payment.reference },
    };
    const failedEvent = await storeWebhookEvent({
      body: failedBody,
      sourceIp: "18.233.137.110",
      ipAllowed: true,
    });
    await processWebhookEvent(failedEvent, failedBody, { gateway });

    const failedOrder = await getDb().order.findUniqueOrThrow({
      where: { id: order.id },
    });
    expect(failedOrder.status).toBe("PAYMENT_FAILED");

    const successEvent = await storeWebhookEvent({
      body: successBody,
      sourceIp: "18.233.137.110",
      ipAllowed: true,
    });
    await processWebhookEvent(successEvent, successBody, { gateway });

    const freshOrder = await getDb().order.findUniqueOrThrow({
      where: { id: order.id },
    });
    const freshPayment = await getDb().payment.findUniqueOrThrow({
      where: { id: payment.id },
    });
    expect(freshOrder.status).toBe("PAID");
    expect(freshPayment.status).toBe("SUCCESSFUL");
    expect(freshPayment.verifiedAt).not.toBeNull();

    const transitions = await getDb().paymentEvent.findMany({
      where: { paymentId: payment.id },
      orderBy: { createdAt: "asc" },
    });
    expect(transitions.map((event) => event.toStatus)).toEqual([
      "INITIATED",
      "FAILED",
      "SUCCESSFUL",
    ]);
  });
});

describe("pickup lifecycle", () => {
  it("accepts, marks ready and consumes the pickup code exactly once", async () => {
    const vendor = await createTestVendor();
    const { order } = await createTestOrder({ vendorId: vendor.id, status: "PAID" });

    await acceptOrder(vendor.id, order.id);
    await markOrderReady(vendor.id, order.id);

    const collected = await collectOrderByCode(vendor.id, order.pickupCode.toLowerCase());
    expect(collected.status).toBe("COLLECTED");

    await expect(
      collectOrderByCode(vendor.id, order.pickupCode)
    ).rejects.toMatchObject({ status: 404 });
  });

  it("rejects a wrong pickup code", async () => {
    const vendor = await createTestVendor();
    await createTestOrder({ vendorId: vendor.id, status: "READY" });
    await expect(collectOrderByCode(vendor.id, "ZZZZZZ")).rejects.toMatchObject({
      status: 404,
    });
  });
});
