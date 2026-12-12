import { beforeEach, describe, expect, it } from "vitest";
import { getDb } from "@/lib/db";
import { autoRejectStaleOrders } from "@/lib/auto-reject";
import { runPayouts } from "@/lib/payouts";
import { refundOrder, syncPendingRefunds } from "@/lib/refunds";
import {
  createTestOrder,
  createTestVendor,
  fakeGateway,
  makeAccountResult,
  makeRefundResult,
  makeTransferResult,
  resetDb,
} from "./helpers";

beforeEach(async () => {
  await resetDb();
});

describe("reject -> refund", () => {
  it("rejects a paid order and records a successful full refund", async () => {
    const vendor = await createTestVendor();
    const { order, payment } = await createTestOrder({
      vendorId: vendor.id,
      status: "PAID",
    });

    const result = await refundOrder(order.id, {
      source: "VENDOR",
      reason: "Kitchen ran out",
      gateway: fakeGateway({ refund: async () => makeRefundResult() }),
    });

    expect(result.ok).toBe(true);
    expect(result.refundStatus).toBe("SUCCESSFUL");

    const freshOrder = await getDb().order.findUniqueOrThrow({
      where: { id: order.id },
    });
    const freshPayment = await getDb().payment.findUniqueOrThrow({
      where: { id: payment.id },
    });
    const refund = await getDb().refund.findFirstOrThrow({
      where: { paymentId: payment.id },
    });

    expect(freshOrder.status).toBe("REFUNDED");
    expect(freshOrder.rejectedAt).not.toBeNull();
    expect(freshOrder.refundedAt).not.toBeNull();
    expect(freshPayment.status).toBe("REFUNDED");
    expect(refund.status).toBe("SUCCESSFUL");
    expect(refund.amountKobo).toBe(250_000);
  });

  it("records SIMULATED when Novac refuses a refund in test mode", async () => {
    const vendor = await createTestVendor();
    const { order, payment } = await createTestOrder({
      vendorId: vendor.id,
      status: "PAID",
    });

    const result = await refundOrder(order.id, {
      source: "VENDOR",
      gateway: fakeGateway({
        refund: async () =>
          makeRefundResult({
            ok: false,
            status: null,
            error: "Refunds not supported in test mode",
          }),
      }),
    });

    expect(result.ok).toBe(true);
    expect(result.simulated).toBe(true);
    const refund = await getDb().refund.findFirstOrThrow({
      where: { paymentId: payment.id },
    });
    const freshOrder = await getDb().order.findUniqueOrThrow({
      where: { id: order.id },
    });
    expect(refund.status).toBe("SIMULATED");
    expect(freshOrder.status).toBe("REFUNDED");
  });

  it("reconciles a PENDING refund to SUCCESSFUL when Novac later confirms it", async () => {
    const vendor = await createTestVendor();
    const { order, payment } = await createTestOrder({
      vendorId: vendor.id,
      status: "PAID",
    });

    const first = await refundOrder(order.id, {
      source: "AUTO",
      reason: "No vendor response within 10 minutes",
      gateway: fakeGateway({
        refund: async () =>
          makeRefundResult({ status: "PENDING", refundReference: "NR-TEST-1" }),
      }),
    });
    expect(first.ok).toBe(false);
    expect(first.refundStatus).toBe("PENDING");
    expect((await getDb().order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe(
      "REJECTED"
    );

    let statusCalls = 0;
    let refundCalls = 0;
    const second = await refundOrder(order.id, {
      source: "ADMIN",
      gateway: fakeGateway({
        refund: async () => {
          refundCalls += 1;
          return makeRefundResult();
        },
        getRefundStatus: async (reference) => {
          statusCalls += 1;
          expect(reference).toBe(payment.reference);
          return makeRefundResult({ status: "SUCCESSFUL", refundReference: "NR-TEST-1" });
        },
      }),
    });

    expect(statusCalls).toBe(1);
    expect(refundCalls).toBe(0);
    expect(second.ok).toBe(true);
    expect(second.refundStatus).toBe("SUCCESSFUL");
    expect(second.orderStatus).toBe("REFUNDED");
    expect(second.paymentStatus).toBe("REFUNDED");

    const refund = await getDb().refund.findFirstOrThrow({
      where: { paymentId: payment.id },
    });
    expect(refund.status).toBe("SUCCESSFUL");
  });

  it("syncPendingRefunds marks FAILED when Novac reports the refund failed", async () => {
    const vendor = await createTestVendor();
    const { order, payment } = await createTestOrder({
      vendorId: vendor.id,
      status: "PAID",
    });

    await refundOrder(order.id, {
      source: "VENDOR",
      gateway: fakeGateway({
        refund: async () =>
          makeRefundResult({ status: "PENDING", refundReference: "NR-TEST-2" }),
      }),
    });

    const results = await syncPendingRefunds({
      gateway: fakeGateway({
        getRefundStatus: async () =>
          makeRefundResult({ status: "FAILED", error: "Refund reversed by bank" }),
      }),
    });

    expect(results).toHaveLength(1);
    expect(results[0].status).toBe("FAILED");
    const refund = await getDb().refund.findFirstOrThrow({
      where: { paymentId: payment.id },
    });
    const freshOrder = await getDb().order.findUniqueOrThrow({
      where: { id: order.id },
    });
    expect(refund.status).toBe("FAILED");
    expect(refund.failureReason).toContain("Refund reversed");
    expect(freshOrder.status).toBe("REJECTED");
  });

  it("auto-rejects a PAID order after 10 minutes", async () => {
    const vendor = await createTestVendor();
    const { order } = await createTestOrder({
      vendorId: vendor.id,
      status: "PAID",
      paidAt: new Date(Date.now() - 11 * 60 * 1000),
    });

    const results = await autoRejectStaleOrders({
      gateway: fakeGateway({ refund: async () => makeRefundResult() }),
    });

    expect(results).toHaveLength(1);
    const freshOrder = await getDb().order.findUniqueOrThrow({
      where: { id: order.id },
    });
    expect(freshOrder.status).toBe("REFUNDED");
    expect(freshOrder.rejectionReason).toContain("10 minutes");
  });
});

describe("daily vendor payouts", () => {
  it("pays collected, unpaid orders using the subtotal only, and is idempotent", async () => {
    const vendor = await createTestVendor();
    const first = await createTestOrder({
      vendorId: vendor.id,
      status: "COLLECTED",
    });
    const second = await createTestOrder({
      vendorId: vendor.id,
      status: "COLLECTED",
    });
    // Already in an earlier batch: must not be paid twice.
    await createTestOrder({ vendorId: vendor.id, status: "COLLECTED", payoutId: "old-batch" });
    // Split-settled: vendor already received the money directly.
    await createTestOrder({
      vendorId: vendor.id,
      status: "COLLECTED",
      splitSettled: true,
    });

    const gateway = fakeGateway({
      verifyAccount: async () => makeAccountResult({ accountName: "VERIFIED VENDOR" }),
      initiateTransfer: async () => makeTransferResult({ status: "SUCCESSFUL" }),
    });

    const run = await runPayouts({ gateway, enabled: true });
    expect(run.ok).toBe(true);
    const result = run.results.find((entry) => entry.vendorId === vendor.id);
    expect(result?.status).toBe("SUCCESSFUL");
    // 2 x ₦2,450 subtotal; the ₦50 platform fee is excluded.
    expect(result?.amountKobo).toBe(490_000);

    const payout = await getDb().payout.findFirstOrThrow({
      where: { vendorId: vendor.id },
      orderBy: { createdAt: "desc" },
    });
    expect(payout.amountKobo).toBe(490_000);
    expect(payout.accountName).toBe("VERIFIED VENDOR");
    expect(payout.orderIds).toHaveLength(2);

    const assigned = await getDb().order.findMany({
      where: { payoutId: payout.id },
    });
    expect(assigned).toHaveLength(2);
    expect(assigned.map((order) => order.id).sort()).toEqual(
      [first.order.id, second.order.id].sort()
    );

    const repeat = await runPayouts({ gateway, enabled: true });
    const repeatResult = repeat.results.find((entry) => entry.vendorId === vendor.id);
    expect(repeatResult?.orderCount ?? 0).toBe(0);
    expect(await getDb().payout.count({ where: { vendorId: vendor.id } })).toBe(2);
  });

  it("records a SIMULATED payout when the transfer fails in test mode", async () => {
    const vendor = await createTestVendor();
    await createTestOrder({ vendorId: vendor.id, status: "COLLECTED" });

    const run = await runPayouts({
      enabled: true,
      gateway: fakeGateway({
        verifyAccount: async () => makeAccountResult(),
        initiateTransfer: async () =>
          makeTransferResult({
            ok: false,
            status: null,
            error: "Payouts not supported in test mode",
          }),
      }),
    });

    expect(run.ok).toBe(true);
    const payout = await getDb().payout.findFirstOrThrow({
      where: { vendorId: vendor.id },
    });
    expect(payout.status).toBe("SIMULATED");
    expect(payout.failureReason).toContain("simulated");
    const orders = await getDb().order.findMany({ where: { payoutId: payout.id } });
    expect(orders).toHaveLength(1);
  });

  it("does not run payouts when FEATURE_PAYOUTS is off", async () => {
    const vendor = await createTestVendor();
    await createTestOrder({ vendorId: vendor.id, status: "COLLECTED" });
    const run = await runPayouts({ enabled: false });
    expect(run.ok).toBe(false);
    expect(run.disabled).toBe(true);
    expect(await getDb().payout.count()).toBe(0);
  });
});
