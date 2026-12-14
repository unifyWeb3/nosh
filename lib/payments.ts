import type { PaymentStatus, Prisma } from "@prisma/client";
import { getDb } from "@/lib/db";
import {
  canTransitionPayment,
  mapNovacPaymentStatus,
} from "@/lib/payment-status";
import { canTransitionOrder, orderStatusForPayment } from "@/lib/order-status";
import {
  hasVerifyPaymentEvidence,
  isSuccessfulWebhookBody,
  novacGateway,
  validateVerification,
  type NovacGateway,
  type VerifyResult,
} from "@/lib/novac";
import type { EventSource } from "@prisma/client";
import { queueAndDispatchOrderNotification } from "@/lib/notifications";

const FINAL: PaymentStatus[] = [
  "SUCCESSFUL",
  "FAILED",
  "ABANDONED",
  "REVERSED",
  "REFUNDED",
];

export interface PaymentSyncResult {
  paymentId: string | null;
  status: PaymentStatus | null;
  orderStatus: string | null;
  changed: boolean;
  skipped: boolean;
  reason: string | null;
  verify: VerifyResult | null;
}

type Tx = Prisma.TransactionClient;

/**
 * Whether a successful transaction webhook for this reference has been
 * received. Webhook rows are stored before processing, so the row for the
 * webhook currently being processed counts too. Rows rejected by the IP
 * guard (result starts with "rejected") never count.
 */
async function hasSuccessfulWebhookReceived(reference: string): Promise<boolean> {
  try {
    const rows = await getDb().webhookEvent.findMany({
      where: {
        OR: [
          { body: { path: ["data", "transactionReference"], equals: reference } },
          { body: { path: ["transactionReference"], equals: reference } },
          { body: { path: ["data", "reference"], equals: reference } },
          { body: { path: ["reference"], equals: reference } },
          { body: { path: ["data", "transactionRef"], equals: reference } },
        ],
      },
      orderBy: { receivedAt: "desc" },
      take: 20,
    });
    return rows.some(
      (row) =>
        !row.result?.startsWith("rejected") &&
        isSuccessfulWebhookBody(row.body, reference)
    );
  } catch (error) {
    console.warn(
      "[payments] could not check successful webhooks:",
      error instanceof Error ? error.message : error
    );
    return false;
  }
}

async function lockPayment(tx: Tx, paymentId: string) {
  await tx.$queryRaw`SELECT id FROM "Payment" WHERE id = ${paymentId} FOR UPDATE`;
}

export async function syncOrderFromPaymentInTx(
  tx: Tx,
  orderId: string,
  paymentStatus: PaymentStatus,
  now: Date
): Promise<string | null> {
  await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${orderId} FOR UPDATE`;
  const order = await tx.order.findUnique({
    where: { id: orderId },
    include: { vendor: { select: { kind: true } } },
  });
  if (!order) return null;

  const next = orderStatusForPayment(paymentStatus, order.status);
  if (!next || !canTransitionOrder(order.status, next)) return order.status;

  const data: Prisma.OrderUpdateInput = { status: next };
  if (next === "PAID" && !order.paidAt) data.paidAt = now;
  if (next === "REFUNDED" && !order.refundedAt) data.refundedAt = now;

  // Transport tickets have no kitchen acceptance step. Payment success is the
  // whole check, so the ticket is issued immediately in the same transaction.
  if (next === "PAID" && order.vendor.kind === "TRANSPORT") {
    data.status = "ACCEPTED";
    data.acceptedAt = now;
  }

  const updated = await tx.order.update({ where: { id: order.id }, data });
  return updated.status;
}

/**
 * Apply a payment status with a row lock, one PaymentEvent per real change,
 * and order-state sync in the same transaction.
 */
export async function applyPaymentStatus(
  paymentId: string,
  toStatus: PaymentStatus,
  source: EventSource,
  options: {
    raw?: unknown;
    feeKobo?: number | null;
    channel?: string | null;
    now?: Date;
  } = {}
): Promise<{ changed: boolean; status: PaymentStatus | null }> {
  const now = options.now ?? new Date();
  const rawReason =
    options.raw && typeof options.raw === "object" && "reason" in options.raw &&
    typeof (options.raw as { reason?: unknown }).reason === "string"
      ? ((options.raw as { reason: string }).reason)
      : undefined;
  const result = await getDb().$transaction(async (tx) => {
    await lockPayment(tx, paymentId);
    const payment = await tx.payment.findUnique({ where: { id: paymentId } });
    if (!payment) return { changed: false, status: null };

    const data: Prisma.PaymentUpdateInput = { lastVerifyAt: now };
    if (options.feeKobo !== null && options.feeKobo !== undefined) {
      data.novacFee = options.feeKobo;
    }
    if (options.channel) data.channel = options.channel;

    if (payment.status === toStatus) {
      await tx.payment.update({ where: { id: payment.id }, data });
      return { changed: false, status: payment.status };
    }
    if (!canTransitionPayment(payment.status, toStatus)) {
      await tx.payment.update({ where: { id: payment.id }, data });
      return { changed: false, status: payment.status };
    }

    if (toStatus === "SUCCESSFUL" && !payment.verifiedAt) {
      data.verifiedAt = now;
    }
    data.status = toStatus;
    data.lastVerifyError = null;

    const updated = await tx.payment.update({ where: { id: payment.id }, data });
    await tx.paymentEvent.create({
      data: {
        paymentId: payment.id,
        fromStatus: payment.status,
        toStatus,
        source,
        raw:
          options.raw === undefined || options.raw === null
            ? undefined
            : (options.raw as Prisma.InputJsonValue),
      },
    });
    await syncOrderFromPaymentInTx(tx, payment.orderId, toStatus, now);
    return { changed: true, status: updated.status };
  });

  if (result.changed) {
    const event =
      toStatus === "SUCCESSFUL"
        ? "PAID"
        : toStatus === "FAILED"
          ? "PAYMENT_FAILED"
          : toStatus === "REFUNDED"
            ? "REFUNDED"
            : null;
    if (event) {
      const payment = await getDb().payment.findUnique({
        where: { id: paymentId },
        select: { orderId: true },
      });
      if (payment) {
        await queueAndDispatchOrderNotification(payment.orderId, event, {
          reason: rawReason,
        });
      }
    }
  }
  return result;
}

async function recordVerifyOutcome(
  paymentId: string,
  now: Date,
  error: string | null,
  extra: { feeKobo?: number | null; channel?: string | null } = {}
): Promise<void> {
  await getDb().$transaction(async (tx) => {
    await lockPayment(tx, paymentId);
    await tx.payment.update({
      where: { id: paymentId },
      data: {
        lastVerifyAt: now,
        lastVerifyError: error,
        ...(extra.feeKobo !== null && extra.feeKobo !== undefined
          ? { novacFee: extra.feeKobo }
          : {}),
        ...(extra.channel ? { channel: extra.channel } : {}),
      },
    });
  });
}

/**
 * Verify-first sync. This is the only function allowed to mark a payment
 * SUCCESSFUL from Novac data.
 */
export async function syncPaymentFromNovac(
  reference: string,
  options: {
    source: EventSource;
    gateway?: NovacGateway;
    force?: boolean;
    now?: Date;
    throttleMs?: number;
    /** Set by the webhook processor when the triggering webhook itself reported success. */
    successfulWebhookReceived?: boolean;
  }
): Promise<PaymentSyncResult> {
  const source = options.source;
  const gateway = options.gateway ?? novacGateway;
  const now = options.now ?? new Date();
  const throttleMs = options.throttleMs ?? 10_000;

  const payment = await getDb().payment.findUnique({ where: { reference } });
  if (!payment) {
    return {
      paymentId: null,
      status: null,
      orderStatus: null,
      changed: false,
      skipped: true,
      reason: "Payment not found.",
      verify: null,
    };
  }

  if (!options.force && FINAL.includes(payment.status) && source !== "WEBHOOK") {
    return {
      paymentId: payment.id,
      status: payment.status,
      orderStatus: null,
      changed: false,
      skipped: true,
      reason: "Payment is already final.",
      verify: null,
    };
  }

  if (
    !options.force &&
    source === "POLL" &&
    payment.lastVerifyAt &&
    now.getTime() - payment.lastVerifyAt.getTime() < throttleMs
  ) {
    return {
      paymentId: payment.id,
      status: payment.status,
      orderStatus: null,
      changed: false,
      skipped: true,
      reason: "Verify throttled: last check was under 10 seconds ago.",
      verify: null,
    };
  }

  let verify: VerifyResult;
  try {
    verify = await gateway.verifyTransaction(reference);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Novac verify request failed.";
    await recordVerifyOutcome(payment.id, now, message);
    return {
      paymentId: payment.id,
      status: payment.status,
      orderStatus: null,
      changed: false,
      skipped: false,
      reason: message,
      verify: null,
    };
  }

  // A "successful" verdict counts as paid only with real payment evidence:
  // a non-empty channel, card last-4 or transfer account number in the
  // Verify response, or a successful webhook for this reference. Novac test
  // mode reports "successful" for initiated-but-unpaid checkouts with all of
  // those empty; those stay PENDING and polling keeps running.
  const successfulWebhookReceived =
    Boolean(options.successfulWebhookReceived) ||
    (await hasSuccessfulWebhookReceived(reference));
  const paymentEvidence = hasVerifyPaymentEvidence(verify);
  const mappedStatus = mapNovacPaymentStatus(verify.rawStatus) ?? verify.status;
  let effectiveStatus = verify.status;
  if (mappedStatus === "SUCCESSFUL") {
    effectiveStatus =
      paymentEvidence || successfulWebhookReceived ? "SUCCESSFUL" : "PENDING";
  }
  verify = {
    ...verify,
    status: effectiveStatus,
    hasPaymentEvidence: paymentEvidence,
    successfulWebhookReceived,
  };

  const identity = {
    reference: payment.reference,
    amountKobo: payment.amountKobo,
    currency: payment.currency,
  };
  const gate = validateVerification(identity, verify);

  if (!gate.ok || !verify.status) {
    const reason =
      gate.reason ??
      (verify.rawStatus
        ? `Unrecognised Novac status: ${verify.rawStatus}`
        : "Novac did not return a transaction status.");
    await recordVerifyOutcome(payment.id, now, reason, {
      feeKobo: verify.feeKobo,
      channel: verify.channel,
    });
    return {
      paymentId: payment.id,
      status: payment.status,
      orderStatus: null,
      changed: false,
      skipped: false,
      reason,
      verify,
    };
  }

  const verifiedStatus = verify.status;

  const result = await getDb().$transaction(async (tx) => {
    await lockPayment(tx, payment.id);
    const current = await tx.payment.findUnique({ where: { id: payment.id } });
    if (!current) {
      return { changed: false, status: null, orderStatus: null, reason: "Payment disappeared." };
    }

    const data: Prisma.PaymentUpdateInput = {
      lastVerifyAt: now,
      lastVerifyError: null,
    };
    if (verify.feeKobo !== null && verify.feeKobo !== undefined) {
      data.novacFee = verify.feeKobo;
    }
    if (verify.channel) data.channel = verify.channel;
    if (
      verifiedStatus === "PENDING" &&
      mapNovacPaymentStatus(verify.rawStatus) === "SUCCESSFUL" &&
      !paymentEvidence &&
      !successfulWebhookReceived
    ) {
      data.lastVerifyError =
        "Novac reported successful but no payment evidence yet (channel, card last4Digits and transfer accountNumber are empty, and no successful webhook was received); keeping payment pending.";
    }

    if (current.status === verifiedStatus) {
      await tx.payment.update({ where: { id: current.id }, data });
      return {
        changed: false,
        status: current.status,
        orderStatus: null,
        reason: "No status change.",
      };
    }
    if (!canTransitionPayment(current.status, verifiedStatus)) {
      await tx.payment.update({ where: { id: current.id }, data });
      return {
        changed: false,
        status: current.status,
        orderStatus: null,
        reason: `Transition ${current.status} -> ${verifiedStatus} is not allowed.`,
      };
    }

    if (verifiedStatus === "SUCCESSFUL" && !current.verifiedAt) {
      data.verifiedAt = now;
    }
    data.status = verifiedStatus;
    const updated = await tx.payment.update({
      where: { id: current.id },
      data,
    });
    await tx.paymentEvent.create({
      data: {
        paymentId: current.id,
        fromStatus: current.status,
        toStatus: verifiedStatus,
        source,
        raw: {
          novacStatus: verify.rawStatus,
          amountKobo: verify.amountKobo,
          chargedAmountKobo: verify.chargedAmountKobo,
          feeKobo: verify.feeKobo,
          currency: verify.currency,
          channel: verify.channel,
          cardLast4Digits: verify.cardLast4Digits,
          transferAccountNumber: verify.transferAccountNumber,
          hasPaymentEvidence: paymentEvidence,
          successfulWebhookReceived,
          domain: verify.domain,
        },
      },
    });
    const orderStatus = await syncOrderFromPaymentInTx(
      tx,
      current.orderId,
      verifiedStatus,
      now
    );
    return {
      changed: true,
      status: updated.status,
      orderStatus,
      reason: null,
    };
  });

  if (result.changed) {
    const event =
      verifiedStatus === "SUCCESSFUL"
        ? "PAID"
        : verifiedStatus === "FAILED"
          ? "PAYMENT_FAILED"
          : null;
    if (event) {
      await queueAndDispatchOrderNotification(payment.orderId, event);
    }
  }

  return {
    paymentId: payment.id,
    status: result.status,
    orderStatus: result.orderStatus,
    changed: result.changed,
    skipped: false,
    reason: result.reason,
    verify,
  };
}

export function normalizeNovacStatus(raw: string | null | undefined): PaymentStatus | null {
  return mapNovacPaymentStatus(raw);
}

/**
 * Whether the browser has returned from Novac checkout for this reference.
 * Novac appends `?reference=…&status=…` to our redirectUrl; if the URL also
 * carries our own `?source=redirect`, the result is a mangled
 * `?source=redirect?reference=…`, so every form must be recognised.
 */
export function isCheckoutRedirectReturn(
  params: {
    source?: string | null;
    reference?: string | null;
    status?: string | null;
  },
  reference: string
): boolean {
  if (params.source?.startsWith("redirect")) return true;
  if (params.reference && params.reference === reference) return true;
  return false;
}

/**
 * Gate for student order-page polling.
 *
 * Verify must never be called before the checkout redirect has returned or a
 * webhook has arrived: in Novac test mode a pre-payment Verify on an
 * initiated checkout returns an empty-evidence "successful" and appears to
 * poison the transaction so a later real payment never records evidence.
 *
 * A poll may verify only when one of these holds:
 *  - the browser just returned from checkout (`source=redirect`), or
 *  - the payment already left INITIATED (PENDING/SUCCESSFUL/FAILED/…), which
 *    can only happen after an earlier post-redirect/post-webhook Verify, or
 *  - a successful webhook for this reference has been received.
 *
 * Otherwise the poll returns the stored state without calling Novac.
 */
export async function syncPaymentForOrderPoll(
  reference: string,
  options: {
    paymentStatus: PaymentStatus | null;
    redirectSource?: boolean;
    gateway?: NovacGateway;
    now?: Date;
  }
): Promise<PaymentSyncResult> {
  const { paymentStatus, redirectSource = false } = options;

  if (!paymentStatus) {
    return {
      paymentId: null,
      status: null,
      orderStatus: null,
      changed: false,
      skipped: true,
      reason: "Payment not found.",
      verify: null,
    };
  }
  if (paymentStatus === "REFUNDED" || paymentStatus === "REVERSED") {
    return {
      paymentId: null,
      status: paymentStatus,
      orderStatus: null,
      changed: false,
      skipped: true,
      reason: "Payment is already final.",
      verify: null,
    };
  }

  const successfulWebhookReceived =
    paymentStatus === "INITIATED" && !redirectSource
      ? await hasSuccessfulWebhookReceived(reference)
      : false;

  const shouldVerify =
    redirectSource || paymentStatus !== "INITIATED" || successfulWebhookReceived;

  if (!shouldVerify) {
    return {
      paymentId: null,
      status: paymentStatus,
      orderStatus: null,
      changed: false,
      skipped: true,
      reason:
        "Not verifying before checkout returns: payment is still INITIATED and no successful webhook has been received.",
      verify: null,
    };
  }

  return syncPaymentFromNovac(reference, {
    source: redirectSource ? "REDIRECT" : "POLL",
    gateway: options.gateway,
    force: redirectSource,
    now: options.now,
  });
}
