import type { OrderStatus, PaymentStatus, RefundStatus } from "@prisma/client";
import { getDb } from "@/lib/db";
import { getNovacMode } from "@/lib/env";
import { newRefundReference } from "@/lib/ids";
import { novacGateway, type NovacGateway } from "@/lib/novac";
import { applyPaymentStatus } from "@/lib/payments";
import { queueAndDispatchOrderNotification } from "@/lib/notifications";

export type RefundSource = "VENDOR" | "ADMIN" | "AUTO";

export interface RefundOrderResult {
  ok: boolean;
  refundId: string | null;
  refundStatus: RefundStatus | null;
  orderStatus: OrderStatus | null;
  paymentStatus: PaymentStatus | null;
  simulated: boolean;
  error: string | null;
}

const REFUNDABLE_ORDER_STATUSES: OrderStatus[] = [
  "PAID",
  "ACCEPTED",
  "READY",
  "ASSIGNED",
  "REJECTED",
];

/**
 * Reconcile one PENDING refund against Novac. Novac accepts refunds
 * asynchronously (`status:"pending"`), and its status endpoint, queried by
 * the *payment* reference, later reports `successful`/`failed`. Without
 * this, a settled refund stays PENDING in Nosh forever and the order never
 * reaches REFUNDED (observed live 2026-12-12: Novac `successful`, Nosh
 * still `PENDING`).
 */
async function reconcilePendingRefundRow(
  refund: { id: string },
  payment: { id: string; reference: string; status: PaymentStatus },
  gateway: NovacGateway,
  now: Date
): Promise<RefundStatus | null> {
  if (typeof gateway.getRefundStatus !== "function") return null;
  let result;
  try {
    result = await gateway.getRefundStatus(payment.reference);
  } catch {
    return null;
  }
  if (!result.ok) return null;

  const db = getDb();
  if (result.status === "SUCCESSFUL") {
    await db.refund.update({
      where: { id: refund.id },
      data: { status: "SUCCESSFUL", failureReason: null },
    });
    if (payment.status !== "REFUNDED") {
      await applyPaymentStatus(payment.id, "REFUNDED", "ADMIN", {
        raw: {
          refundReference: result.refundReference,
          provider: result.raw,
          reconciled: true,
        },
        now,
      });
    }
    return "SUCCESSFUL";
  }
  if (result.status === "FAILED") {
    const failureReason =
      result.error ?? "Novac reports this refund as failed.";
    await db.refund.update({
      where: { id: refund.id },
      data: {
        status: "FAILED",
        failureReason,
      },
    });
    const paymentOrder = await db.payment.findUnique({
      where: { id: payment.id },
      select: { orderId: true },
    });
    if (paymentOrder) {
      await queueAndDispatchOrderNotification(paymentOrder.orderId, "REJECTED", {
        reason: failureReason,
      });
    }
    return "FAILED";
  }
  const paymentOrder = await db.payment.findUnique({
    where: { id: payment.id },
    select: { orderId: true },
  });
  if (paymentOrder) {
    await queueAndDispatchOrderNotification(paymentOrder.orderId, "REJECTED", {
      reason: "Novac accepted the refund and it is still processing.",
    });
  }
  return "PENDING";
}

/**
 * Lazily reconcile PENDING refunds (admin overview, order page/API, refund
 * retries). There is no always-on worker on the free deployment, so this
 * runs on page loads like the 10-minute auto-reject rule.
 */
export async function syncPendingRefunds(
  options: {
    gateway?: NovacGateway;
    now?: Date;
    limit?: number;
    paymentId?: string;
  } = {}
): Promise<Array<{ refundId: string; status: RefundStatus }>> {
  const gateway = options.gateway ?? novacGateway;
  const now = options.now ?? new Date();
  const rows = await getDb().refund.findMany({
    where: {
      status: "PENDING",
      kind: "FULL",
      ...(options.paymentId ? { paymentId: options.paymentId } : {}),
    },
    orderBy: { createdAt: "asc" },
    take: options.limit ?? 10,
    include: {
      payment: { select: { id: true, reference: true, status: true } },
    },
  });

  const results: Array<{ refundId: string; status: RefundStatus }> = [];
  for (const row of rows) {
    const status = await reconcilePendingRefundRow(
      row,
      row.payment,
      gateway,
      now
    ).catch(() => null);
    if (status) results.push({ refundId: row.id, status });
  }
  return results;
}

/**
 * Reject + full refund. The Novac refund is always for the full amount the
 * student paid. In test mode a refused refund is recorded as SIMULATED and
 * labelled, never silently presented as a real refund.
 */
export async function refundOrder(
  orderId: string,
  options: {
    source: RefundSource;
    reason?: string;
    gateway?: NovacGateway;
    now?: Date;
  }
): Promise<RefundOrderResult> {
  const gateway = options.gateway ?? novacGateway;
  const now = options.now ?? new Date();
  const db = getDb();

  const order = await db.order.findUnique({
    where: { id: orderId },
    include: { payment: { include: { refunds: true } } },
  });
  if (!order) {
    return emptyResult("Order not found.");
  }
  if (!order.payment) {
    return emptyResult("Order has no payment record.");
  }

  const existing = order.payment.refunds.find(
    (refund) =>
      refund.kind === "FULL" &&
      ["PENDING", "SUCCESSFUL", "SIMULATED"].includes(refund.status)
  );
  if (existing) {
    if (existing.status === "PENDING") {
      // A previous attempt is still pending at Novac; reconcile before
      // answering so a settled refund reaches REFUNDED here instead of
      // being reported pending forever.
      await reconcilePendingRefundRow(existing, order.payment, gateway, now).catch(
        () => null
      );
      const [freshOrder, freshRefund] = await Promise.all([
        db.order.findUniqueOrThrow({ where: { id: order.id } }),
        db.refund.findUniqueOrThrow({ where: { id: existing.id } }),
      ]);
      const freshPayment = await db.payment.findUniqueOrThrow({
        where: { id: order.payment.id },
      });
      return {
        ok: freshRefund.status === "SUCCESSFUL" || freshRefund.status === "SIMULATED",
        refundId: freshRefund.id,
        refundStatus: freshRefund.status,
        orderStatus: freshOrder.status,
        paymentStatus: freshPayment.status,
        simulated: freshRefund.status === "SIMULATED",
        error:
          freshRefund.status === "PENDING"
            ? "Novac accepted the refund and it is still processing."
            : freshRefund.status === "FAILED"
              ? (freshRefund.failureReason ?? "Novac reports this refund as failed.")
              : null,
      };
    }
    return {
      ok: true,
      refundId: existing.id,
      refundStatus: existing.status,
      orderStatus: order.status,
      paymentStatus: order.payment.status,
      simulated: existing.status === "SIMULATED",
      error: null,
    };
  }

  if (order.status === "REFUNDED") {
    return {
      ok: true,
      refundId: null,
      refundStatus: null,
      orderStatus: order.status,
      paymentStatus: order.payment.status,
      simulated: false,
      error: null,
    };
  }
  if (order.status === "COLLECTED") {
    return emptyResult("Collected orders cannot be refunded from this screen.");
  }
  if (!REFUNDABLE_ORDER_STATUSES.includes(order.status)) {
    return emptyResult(
      `Order is ${order.status}; only paid or active orders can be refunded.`
    );
  }
  if (order.payment.status !== "SUCCESSFUL") {
    return emptyResult(
      `Payment is ${order.payment.status}; there is no successful charge to refund.`
    );
  }

  const reason =
    options.reason?.trim() ||
    (options.source === "AUTO"
      ? "No vendor response within 10 minutes"
      : options.source === "ADMIN"
        ? "Refunded by Nosh admin"
        : "Rejected by vendor");

  const prepared = await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${orderId} FOR UPDATE`;
    const fresh = await tx.order.findUnique({
      where: { id: orderId },
      include: { payment: { include: { refunds: true } } },
    });
    if (!fresh || !fresh.payment) return { refundId: null, error: "Order not found." };

    const already = fresh.payment.refunds.find(
      (refund) =>
        refund.kind === "FULL" &&
        ["PENDING", "SUCCESSFUL", "SIMULATED"].includes(refund.status)
    );
    if (already) return { refundId: already.id, existing: true, error: null };

    if (fresh.status !== "REJECTED") {
      if (!["PAID", "ACCEPTED", "READY", "ASSIGNED"].includes(fresh.status)) {
        return {
          refundId: null,
          error: `Order is ${fresh.status}; it cannot be rejected now.`,
        };
      }
      await tx.order.update({
        where: { id: fresh.id },
        data: {
          status: "REJECTED",
          rejectedAt: now,
          rejectionReason: reason,
        },
      });
    }

    const refund = await tx.refund.create({
      data: {
        paymentId: fresh.payment.id,
        reference: newRefundReference(fresh.payment.reference),
        amountKobo: fresh.payment.amountKobo,
        status: "PENDING",
      },
    });
    return { refundId: refund.id, error: null };
  });

  if (!prepared.refundId) {
    return emptyResult(prepared.error ?? "Could not start refund.");
  }
  if ("existing" in prepared && prepared.existing) {
    return {
      ok: true,
      refundId: prepared.refundId,
      refundStatus: "PENDING",
      orderStatus: order.status,
      paymentStatus: order.payment.status,
      simulated: false,
      error: null,
    };
  }

  const refund = await db.refund.findUniqueOrThrow({
    where: { id: prepared.refundId },
  });

  let result;
  try {
    result = await gateway.refund(order.payment.reference, {
      merchantNote: `Nosh: ${reason}`,
      customerNote: reason,
    });
  } catch (error) {
    result = {
      ok: false,
      status: null,
      refundReference: null,
      amountKobo: null,
      error: error instanceof Error ? error.message : "Refund request failed.",
      httpStatus: null,
      keyKind: null,
      message: null,
      raw: null,
    };
  }

  const providerSucceeded = result.ok && result.status === "SUCCESSFUL";
  const providerPending = result.ok && (result.status === "PENDING" || result.status === null);
  const testMode = getNovacMode() === "test";

  if (providerSucceeded) {
    await db.refund.update({
      where: { id: refund.id },
      data: { status: "SUCCESSFUL" },
    });
    const applied = await applyPaymentStatus(
      order.payment.id,
      "REFUNDED",
      options.source === "VENDOR" ? "VENDOR" : "ADMIN",
      {
        raw: {
          refundReference: result.refundReference,
          provider: result.raw,
          reason,
        },
        now,
      }
    );
    const updatedOrder = await db.order.findUniqueOrThrow({ where: { id: orderId } });
    return {
      ok: true,
      refundId: refund.id,
      refundStatus: "SUCCESSFUL",
      orderStatus: updatedOrder.status,
      paymentStatus: applied.status,
      simulated: false,
      error: null,
    };
  }

  if (providerPending) {
    await queueAndDispatchOrderNotification(order.id, "REJECTED", { reason });
    return {
      ok: false,
      refundId: refund.id,
      refundStatus: "PENDING",
      orderStatus: "REJECTED",
      paymentStatus: order.payment.status,
      simulated: false,
      error: "Novac accepted the refund and it is still processing.",
    };
  }

  const failureReason =
    result.error ??
    (result.status === "FAILED"
      ? "Novac refused the refund."
      : "Novac did not confirm the refund.");

  if (testMode) {
    await db.refund.update({
      where: { id: refund.id },
      data: {
        status: "SIMULATED",
        failureReason: `${failureReason} (simulated in test mode)`,
      },
    });
    const applied = await applyPaymentStatus(
      order.payment.id,
      "REFUNDED",
      options.source === "VENDOR" ? "VENDOR" : "ADMIN",
      {
        raw: {
          simulated: true,
          failureReason,
          reason,
        },
        now,
      }
    );
    const updatedOrder = await db.order.findUniqueOrThrow({ where: { id: orderId } });
    return {
      ok: true,
      refundId: refund.id,
      refundStatus: "SIMULATED",
      orderStatus: updatedOrder.status,
      paymentStatus: applied.status,
      simulated: true,
      error: null,
    };
  }

  await db.refund.update({
    where: { id: refund.id },
    data: { status: "FAILED", failureReason },
  });
  await queueAndDispatchOrderNotification(order.id, "REJECTED", {
    reason: failureReason,
  });
  return {
    ok: false,
    refundId: refund.id,
    refundStatus: "FAILED",
    orderStatus: "REJECTED",
    paymentStatus: order.payment.status,
    simulated: false,
    error: failureReason,
  };
}

function emptyResult(error: string): RefundOrderResult {
  return {
    ok: false,
    refundId: null,
    refundStatus: null,
    orderStatus: null,
    paymentStatus: null,
    simulated: false,
    error,
  };
}
