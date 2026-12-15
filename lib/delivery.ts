import type { Order, Prisma, RefundStatus } from "@prisma/client";
import { ApiError } from "@/lib/api";
import { getDb } from "@/lib/db";
import { getNovacMode } from "@/lib/env";
import { newRefundReference } from "@/lib/ids";
import { novacGateway, type NovacGateway } from "@/lib/novac";
import { queueAndDispatchOrderNotification } from "@/lib/notifications";
import {
  DELIVERY_KEEP_WAITING_MS,
  deliveryPickupOffer,
  type DeliveryPickupOffer,
} from "@/lib/order-policy";
import { refundOrder, type RefundOrderResult } from "@/lib/refunds";
import { startOfDayLagos } from "@/lib/time";

export const DELIVERY_CODE_LENGTH = 4;
export const DELIVERY_NOTE_LIMIT = 160;
export { deliveryPickupOffer };
export type { DeliveryPickupOffer };

export interface DeliveryZoneView {
  id: string;
  vendorId: string | null;
  vendorName: string | null;
  name: string;
  feeKobo: number;
  active: boolean;
  sortOrder: number;
}

function toZoneView(
  zone: {
    id: string;
    vendorId: string | null;
    name: string;
    feeKobo: number;
    active: boolean;
    sortOrder: number;
    vendor?: { name: string } | null;
  }
): DeliveryZoneView {
  return {
    id: zone.id,
    vendorId: zone.vendorId,
    vendorName: zone.vendor?.name ?? null,
    name: zone.name,
    feeKobo: zone.feeKobo,
    active: zone.active,
    sortOrder: zone.sortOrder,
  };
}

/**
 * Zones a student can choose from at this kitchen. A kitchen's own active
 * zones win over the campus-wide default zones, so a vendor can opt out of a
 * shared zone by adding its own list.
 */
export async function getDeliveryZonesForVendor(
  vendorId: string
): Promise<DeliveryZoneView[]> {
  const zones = await getDb().deliveryZone.findMany({
    where: {
      active: true,
      OR: [{ vendorId }, { vendorId: null }],
    },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
  });
  const own = zones.filter((zone) => zone.vendorId === vendorId);
  const chosen = own.length > 0 ? own : zones.filter((zone) => zone.vendorId === null);
  return chosen.map(toZoneView);
}

export async function resolveDeliveryZone(
  vendorId: string,
  zoneId: string
): Promise<DeliveryZoneView> {
  const zone = await getDb().deliveryZone.findFirst({
    where: {
      id: zoneId,
      active: true,
      OR: [{ vendorId }, { vendorId: null }],
    },
    include: { vendor: { select: { name: true } } },
  });
  if (!zone) {
    throw new ApiError(
      400,
      "That delivery zone is not available for this kitchen.",
      "BAD_ZONE"
    );
  }
  return toZoneView(zone);
}

export async function listAllDeliveryZones(): Promise<DeliveryZoneView[]> {
  const zones = await getDb().deliveryZone.findMany({
    orderBy: [{ vendorId: "asc" }, { sortOrder: "asc" }, { name: "asc" }],
    include: { vendor: { select: { name: true } } },
  });
  return zones.map(toZoneView);
}

export interface CreateZoneInput {
  vendorId?: string | null;
  name: string;
  feeKobo: number;
  active?: boolean;
  sortOrder?: number;
}

export async function createDeliveryZone(
  input: CreateZoneInput
): Promise<DeliveryZoneView> {
  const name = input.name.trim();
  if (name.length < 2) {
    throw new ApiError(400, "Give the zone a name.", "VALIDATION_ERROR");
  }
  if (input.feeKobo < 0 || input.feeKobo > 2_000_000) {
    throw new ApiError(
      400,
      "Delivery fee must be between 0 and 20,000 naira.",
      "VALIDATION_ERROR"
    );
  }
  if (input.vendorId) {
    const vendor = await getDb().vendor.findUnique({
      where: { id: input.vendorId },
      select: { id: true },
    });
    if (!vendor) throw new ApiError(404, "Kitchen not found.", "NOT_FOUND");
  }
  const existing = await getDb().deliveryZone.findFirst({
    where: { vendorId: input.vendorId ?? null, name },
    select: { id: true },
  });
  if (existing) {
    throw new ApiError(
      409,
      "A zone with that name already exists for this scope.",
      "DUPLICATE_ZONE"
    );
  }
  const zone = await getDb().deliveryZone.create({
    data: {
      vendorId: input.vendorId ?? null,
      name,
      feeKobo: input.feeKobo,
      active: input.active ?? true,
      sortOrder: input.sortOrder ?? 0,
    },
    include: { vendor: { select: { name: true } } },
  });
  return toZoneView(zone);
}

export async function updateDeliveryZone(
  id: string,
  input: {
    name?: string;
    feeKobo?: number;
    active?: boolean;
    sortOrder?: number;
  }
): Promise<DeliveryZoneView> {
  const existing = await getDb().deliveryZone.findUnique({ where: { id } });
  if (!existing) throw new ApiError(404, "Zone not found.", "NOT_FOUND");
  if (input.feeKobo !== undefined && (input.feeKobo < 0 || input.feeKobo > 2_000_000)) {
    throw new ApiError(
      400,
      "Delivery fee must be between 0 and 20,000 naira.",
      "VALIDATION_ERROR"
    );
  }
  if (input.name !== undefined) {
    const name = input.name.trim();
    if (name.length < 2) {
      throw new ApiError(400, "Give the zone a name.", "VALIDATION_ERROR");
    }
    const clash = await getDb().deliveryZone.findFirst({
      where: {
        id: { not: id },
        vendorId: existing.vendorId,
        name,
      },
      select: { id: true },
    });
    if (clash) {
      throw new ApiError(
        409,
        "A zone with that name already exists for this scope.",
        "DUPLICATE_ZONE"
      );
    }
  }
  const zone = await getDb().deliveryZone.update({
    where: { id },
    data: {
      ...(input.name !== undefined ? { name: input.name.trim() } : {}),
      ...(input.feeKobo !== undefined ? { feeKobo: input.feeKobo } : {}),
      ...(input.active !== undefined ? { active: input.active } : {}),
      ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
    },
    include: { vendor: { select: { name: true } } },
  });
  return toZoneView(zone);
}

export async function deactivateDeliveryZone(id: string): Promise<void> {
  const result = await getDb().deliveryZone.updateMany({
    where: { id },
    data: { active: false },
  });
  if (result.count === 0) throw new ApiError(404, "Zone not found.", "NOT_FOUND");
}

async function lockedOrder(
  tx: Prisma.TransactionClient,
  orderId: string
): Promise<Order | null> {
  await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${orderId} FOR UPDATE`;
  return tx.order.findUnique({ where: { id: orderId } });
}

export async function keepWaitingForRider(
  orderId: string,
  now: Date = new Date()
): Promise<DeliveryPickupOffer> {
  const updated = await getDb().$transaction(async (tx) => {
    const order = await lockedOrder(tx, orderId);
    if (!order) throw new ApiError(404, "Order not found.", "NOT_FOUND");
    if (order.fulfilment !== "DELIVERY" || order.status !== "READY" || order.riderId) {
      throw new ApiError(
        409,
        "This order is no longer waiting for a rider.",
        "INVALID_STATE"
      );
    }
    return tx.order.update({
      where: { id: order.id },
      data: {
        deliveryKeepWaitingUntil: new Date(now.getTime() + DELIVERY_KEEP_WAITING_MS),
      },
    });
  });
  return deliveryPickupOffer(updated, now);
}

async function reconcilePartialRefund(
  refund: { id: string; status: RefundStatus },
  payment: { id: string; reference: string },
  gateway: NovacGateway
): Promise<RefundStatus> {
  if (refund.status !== "PENDING" || typeof gateway.getRefundStatus !== "function") {
    return refund.status;
  }
  let result;
  try {
    result = await gateway.getRefundStatus(payment.reference);
  } catch {
    return "PENDING";
  }
  if (!result.ok) return "PENDING";
  if (result.status === "SUCCESSFUL") {
    await getDb().refund.update({
      where: { id: refund.id },
      data: { status: "SUCCESSFUL", failureReason: null },
    });
    return "SUCCESSFUL";
  }
  if (result.status === "FAILED") {
    await getDb().refund.update({
      where: { id: refund.id },
      data: {
        status: "FAILED",
        failureReason: result.error ?? "Novac reports this refund as failed.",
      },
    });
    return "FAILED";
  }
  return "PENDING";
}

export interface SwitchToPickupResult {
  ok: boolean;
  orderStatus: string;
  refundStatus: RefundStatus | null;
  amountKobo: number;
  simulated: boolean;
  error: string | null;
}

/**
 * Switch a riderless READY delivery order back to pickup and refund only the
 * delivery fee (a PARTIAL refund). Food and platform fee stay charged. The
 * switch and the refund row are created in one transaction; if the provider
 * refuses in live mode, the order is switched back so the student is never
 * left without the delivery they paid for.
 */
export async function switchDeliveryOrderToPickup(
  orderId: string,
  options: { gateway?: NovacGateway; now?: Date } = {}
): Promise<SwitchToPickupResult> {
  const gateway = options.gateway ?? novacGateway;
  const now = options.now ?? new Date();
  const db = getDb();

  const prepared = await db.$transaction(async (tx) => {
    const order = await lockedOrder(tx, orderId);
    if (!order) throw new ApiError(404, "Order not found.", "NOT_FOUND");
    if (order.fulfilment === "PICKUP" && order.deliveryFeeRefundedKobo > 0) {
      return {
        alreadyPickup: true as const,
        refundId: null,
        amountKobo: order.deliveryFeeRefundedKobo,
        orderStatus: order.status,
      };
    }
    if (order.status !== "READY" || order.riderId) {
      throw new ApiError(
        409,
        "A rider is already handling this order, so it cannot switch to pickup.",
        "RIDER_ASSIGNED"
      );
    }
    if (order.fulfilment !== "DELIVERY") {
      throw new ApiError(409, "This order is already pickup.", "INVALID_STATE");
    }
    const payment = await tx.payment.findUnique({
      where: { orderId: order.id },
      include: { refunds: true },
    });
    if (!payment) throw new ApiError(409, "This order has no payment.", "INVALID_STATE");
    const existing = payment.refunds.find((refund) => refund.kind === "PARTIAL");
    if (existing) {
      return {
        alreadyPickup: false as const,
        existingRefund: true as const,
        refundId: existing.id,
        amountKobo: existing.amountKobo,
        orderStatus: order.status,
        payment,
        refundStatus: existing.status,
      };
    }
    if (order.deliveryFeeKobo <= 0) {
      const updated = await tx.order.update({
        where: { id: order.id },
        data: {
          fulfilment: "PICKUP",
          deliveryFeeRefundedKobo: 0,
          deliveryKeepWaitingUntil: null,
        },
      });
      return {
        alreadyPickup: false as const,
        existingRefund: false as const,
        refundId: null,
        amountKobo: 0,
        orderStatus: updated.status,
        payment,
        refundStatus: null,
      };
    }

    const refund = await tx.refund.create({
      data: {
        paymentId: payment.id,
        reference: newRefundReference(payment.reference),
        kind: "PARTIAL",
        amountKobo: order.deliveryFeeKobo,
        status: "PENDING",
      },
    });
    const updated = await tx.order.update({
      where: { id: order.id },
      data: {
        fulfilment: "PICKUP",
        deliveryFeeRefundedKobo: order.deliveryFeeKobo,
        deliveryKeepWaitingUntil: null,
      },
    });
    return {
      alreadyPickup: false as const,
      existingRefund: false as const,
      refundId: refund.id,
      amountKobo: refund.amountKobo,
      orderStatus: updated.status,
      payment,
      refundStatus: refund.status,
    };
  });

  if (!prepared.refundId) {
    return {
      ok: true,
      orderStatus: prepared.orderStatus,
      refundStatus: null,
      amountKobo: prepared.amountKobo,
      simulated: false,
      error: null,
    };
  }

  const refund = await db.refund.findUniqueOrThrow({
    where: { id: prepared.refundId },
  });
  const payment = await db.payment.findUniqueOrThrow({
    where: { id: refund.paymentId },
  });

  if (prepared.existingRefund) {
    const reconciled = await reconcilePartialRefund(refund, payment, gateway);
    return {
      ok: reconciled === "SUCCESSFUL" || reconciled === "SIMULATED",
      orderStatus: prepared.orderStatus,
      refundStatus: reconciled,
      amountKobo: refund.amountKobo,
      simulated: reconciled === "SIMULATED",
      error:
        reconciled === "FAILED"
          ? (refund.failureReason ?? "Novac reports this refund as failed.")
          : reconciled === "PENDING"
            ? "Novac accepted the delivery-fee refund and it is still processing."
            : null,
    };
  }

  let result;
  try {
    result = await gateway.partialRefund({
      reference: payment.reference,
      amountKobo: refund.amountKobo,
      customerNote: "Nosh: delivery switched to pickup",
      merchantNote: `Delivery fee refund for ${orderId}`,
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
  const providerPending =
    result.ok && (result.status === "PENDING" || result.status === null);

  if (providerSucceeded) {
    await db.refund.update({
      where: { id: refund.id },
      data: { status: "SUCCESSFUL", failureReason: null },
    });
    return {
      ok: true,
      orderStatus: prepared.orderStatus,
      refundStatus: "SUCCESSFUL",
      amountKobo: refund.amountKobo,
      simulated: false,
      error: null,
    };
  }

  if (providerPending) {
    return {
      ok: true,
      orderStatus: prepared.orderStatus,
      refundStatus: "PENDING",
      amountKobo: refund.amountKobo,
      simulated: false,
      error: null,
    };
  }

  const failure =
    result.error ??
    (result.status === "FAILED"
      ? "Novac refused the partial refund."
      : "Novac did not confirm the partial refund.");

  if (getNovacMode() === "test") {
    await db.refund.update({
      where: { id: refund.id },
      data: {
        status: "SIMULATED",
        failureReason: `${failure} (simulated in test mode)`,
      },
    });
    return {
      ok: true,
      orderStatus: prepared.orderStatus,
      refundStatus: "SIMULATED",
      amountKobo: refund.amountKobo,
      simulated: true,
      error: null,
    };
  }

  // Provider refused in live mode: put the delivery back and record the
  // failed partial refund, otherwise the student paid a fee for nothing.
  await db.$transaction([
    db.order.update({
      where: { id: orderId },
      data: {
        fulfilment: "DELIVERY",
        deliveryFeeRefundedKobo: 0,
        deliveryKeepWaitingUntil: new Date(
          now.getTime() + DELIVERY_KEEP_WAITING_MS
        ),
      },
    }),
    db.refund.update({
      where: { id: refund.id },
      data: { status: "FAILED", failureReason: failure },
    }),
  ]);
  return {
    ok: false,
    orderStatus: "READY",
    refundStatus: "FAILED",
    amountKobo: refund.amountKobo,
    simulated: false,
    error: failure,
  };
}

/**
 * Reconcile PARTIAL refunds (delivery fee) without touching the payment or
 * order status: a partial refund never means the whole order was refunded.
 */
export async function syncPendingDeliveryRefunds(
  options: { gateway?: NovacGateway; limit?: number } = {}
): Promise<Array<{ refundId: string; status: RefundStatus }>> {
  const gateway = options.gateway ?? novacGateway;
  const rows = await getDb().refund.findMany({
    where: { status: "PENDING", kind: "PARTIAL" },
    orderBy: { createdAt: "asc" },
    take: options.limit ?? 10,
    include: { payment: { select: { id: true, reference: true } } },
  });
  const results: Array<{ refundId: string; status: RefundStatus }> = [];
  for (const row of rows) {
    const status = await reconcilePartialRefund(row, row.payment, gateway).catch(
      () => null
    );
    if (status) results.push({ refundId: row.id, status });
  }
  return results;
}

export interface RiderOrderView {
  id: string;
  reference: string;
  status: string;
  vendorName: string;
  vendorLocation: string;
  zoneName: string | null;
  landmark: string | null;
  feeKobo: number;
  customerFirstName: string | null;
  customerPhone: string | null;
  specialInstructions: string | null;
  readyAt: string | null;
  assignedAt: string | null;
  pickedUpAt: string | null;
  deliveredAt: string | null;
  minutesToReady: number | null;
  itemCount: number;
}

type RiderOrderRow = Prisma.OrderGetPayload<{
  include: { vendor: { select: { name: true; location: true } } };
}>;

export function riderOrderView(
  order: RiderOrderRow,
  options: { includeCustomer: boolean; now?: Date } = { includeCustomer: false }
): RiderOrderView {
  const items = Array.isArray(order.itemsJson) ? order.itemsJson : [];
  let itemCount = 0;
  for (const entry of items) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const quantity = (entry as Record<string, unknown>).quantity;
    if (typeof quantity === "number") itemCount += quantity;
  }
  const now = options.now ?? new Date();
  return {
    id: order.id,
    reference: order.reference,
    status: order.status,
    vendorName: order.vendor.name,
    vendorLocation: order.vendor.location,
    zoneName: order.deliveryZoneName,
    landmark: options.includeCustomer ? order.deliveryLandmark : null,
    feeKobo: order.deliveryFeeKobo,
    customerFirstName: options.includeCustomer
      ? order.customerName.trim().split(/\s+/)[0] || "Student"
      : null,
    customerPhone:
      options.includeCustomer && order.status !== "DELIVERED"
        ? order.customerPhone
        : null,
    specialInstructions: options.includeCustomer
      ? order.specialInstructions
      : null,
    readyAt: order.readyAt?.toISOString() ?? null,
    assignedAt: order.assignedAt?.toISOString() ?? null,
    pickedUpAt: order.pickedUpAt?.toISOString() ?? null,
    deliveredAt: order.deliveredAt?.toISOString() ?? null,
    minutesToReady: order.readyAt
      ? Math.max(0, Math.floor((now.getTime() - order.readyAt.getTime()) / 60_000))
      : null,
    itemCount,
  };
}

const riderOrderInclude = {
  vendor: { select: { name: true, location: true } },
} satisfies Prisma.OrderInclude;

export interface RiderDashboard {
  rider: {
    id: string;
    name: string;
    phone: string;
    approved: boolean;
    hasBankDetails: boolean;
  };
  openJobs: RiderOrderView[];
  activeJobs: RiderOrderView[];
  completedToday: RiderOrderView[];
  stats: {
    deliveredToday: number;
    earnedTodayKobo: number;
    unpaidKobo: number;
    lifetimeDelivered: number;
  };
}

export async function getRiderDashboard(
  riderId: string
): Promise<RiderDashboard | null> {
  const db = getDb();
  const rider = await db.rider.findUnique({ where: { id: riderId } });
  if (!rider) return null;
  const startOfToday = startOfDayLagos();
  const [open, active, completed, unpaid, lifetime] = await Promise.all([
    db.order.findMany({
      where: {
        fulfilment: "DELIVERY",
        status: "READY",
        riderId: null,
      },
      include: riderOrderInclude,
      orderBy: { readyAt: "asc" },
      take: 40,
    }),
    db.order.findMany({
      where: {
        riderId,
        status: { in: ["ASSIGNED", "PICKED_UP"] },
      },
      include: riderOrderInclude,
      orderBy: { assignedAt: "asc" },
      take: 10,
    }),
    db.order.findMany({
      where: {
        riderId,
        status: "DELIVERED",
        deliveredAt: { gte: startOfToday },
      },
      include: riderOrderInclude,
      orderBy: { deliveredAt: "desc" },
      take: 30,
    }),
    db.order.aggregate({
      where: {
        riderId,
        status: "DELIVERED",
        riderPayoutId: null,
      },
      _sum: { deliveryFeeKobo: true },
    }),
    db.order.count({ where: { riderId, status: "DELIVERED" } }),
  ]);

  const completedToday = completed.map((order) =>
    riderOrderView(order, { includeCustomer: false })
  );
  return {
    rider: {
      id: rider.id,
      name: rider.name,
      phone: rider.phone,
      approved: rider.approved,
      hasBankDetails: Boolean(
        rider.bankCode && rider.accountNumber && rider.accountName
      ),
    },
    openJobs: open.map((order) =>
      riderOrderView(order, { includeCustomer: false })
    ),
    activeJobs: active.map((order) =>
      riderOrderView(order, { includeCustomer: true })
    ),
    completedToday,
    stats: {
      deliveredToday: completedToday.length,
      earnedTodayKobo: completedToday.reduce(
        (sum, order) => sum + order.feeKobo,
        0
      ),
      unpaidKobo: unpaid._sum.deliveryFeeKobo ?? 0,
      lifetimeDelivered: lifetime,
    },
  };
}

export async function takeDeliveryJob(
  riderId: string,
  orderId: string
): Promise<RiderOrderView> {
  const db = getDb();
  const updated = await db.$transaction(async (tx) => {
    const order = await lockedOrder(tx, orderId);
    if (
      !order ||
      order.fulfilment !== "DELIVERY" ||
      order.status !== "READY" ||
      order.riderId
    ) {
      throw new ApiError(
        409,
        "Another rider has already taken this job.",
        "JOB_TAKEN"
      );
    }
    const claimed = await tx.order.updateMany({
      where: {
        id: orderId,
        fulfilment: "DELIVERY",
        status: "READY",
        riderId: null,
      },
      data: {
        riderId,
        status: "ASSIGNED",
        assignedAt: new Date(),
      },
    });
    if (claimed.count !== 1) {
      throw new ApiError(
        409,
        "Another rider has already taken this job.",
        "JOB_TAKEN"
      );
    }
    return tx.order.findUniqueOrThrow({
      where: { id: orderId },
      include: riderOrderInclude,
    });
  });
  return riderOrderView(updated, { includeCustomer: true });
}

export async function markDeliveryPickedUp(
  riderId: string,
  orderId: string,
  rawCode: string
): Promise<RiderOrderView> {
  const code = rawCode.trim().toUpperCase();
  const updated = await getDb().$transaction(async (tx) => {
    const order = await lockedOrder(tx, orderId);
    if (!order || order.riderId !== riderId) {
      throw new ApiError(404, "Job not found.", "NOT_FOUND");
    }
    if (order.status !== "ASSIGNED") {
      throw new ApiError(
        409,
        "This job is no longer waiting for pickup.",
        "INVALID_STATE"
      );
    }
    if (order.pickupCode.toUpperCase() !== code) {
      throw new ApiError(
        400,
        "Ask the kitchen for the pickup code and try again.",
        "BAD_CODE"
      );
    }
    return tx.order.update({
      where: { id: order.id },
      data: { status: "PICKED_UP", pickedUpAt: new Date() },
      include: riderOrderInclude,
    });
  });
  await queueAndDispatchOrderNotification(updated.id, "PICKED_UP");
  return riderOrderView(updated, { includeCustomer: true });
}

/**
 * The delivery code is four digits, so wrong guesses are capped: after
 * DELIVERY_CODE_MAX_FAILURES misses the job locks for DELIVERY_CODE_LOCK_MS.
 * That turns trying all 10,000 codes into weeks of work. The count lives on
 * the order row, not in memory, so it holds across serverless instances.
 */
export const DELIVERY_CODE_MAX_FAILURES = 5;
export const DELIVERY_CODE_LOCK_MS = 15 * 60 * 1000;

function lockedMessage(until: Date, now: Date): string {
  const minutes = Math.max(1, Math.ceil((until.getTime() - now.getTime()) / 60_000));
  return `Too many wrong delivery codes. This job is locked for ${minutes} more minute${
    minutes === 1 ? "" : "s"
  }. Confirm the code with the student, or contact Nosh support.`;
}

export async function markDeliveryDelivered(
  riderId: string,
  orderId: string,
  rawCode: string,
  now: Date = new Date()
): Promise<RiderOrderView> {
  const code = rawCode.trim();
  // A wrong code must still commit its failure count, so the transaction
  // returns an outcome instead of throwing, and the error is raised after.
  const outcome = await getDb().$transaction(async (tx) => {
    const order = await lockedOrder(tx, orderId);
    if (!order || order.riderId !== riderId) {
      throw new ApiError(404, "Job not found.", "NOT_FOUND");
    }
    if (order.status !== "PICKED_UP") {
      throw new ApiError(
        409,
        "Mark the food picked up before completing the delivery.",
        "INVALID_STATE"
      );
    }
    if (
      order.deliveryCodeLockedUntil &&
      order.deliveryCodeLockedUntil.getTime() > now.getTime()
    ) {
      return { kind: "locked" as const, until: order.deliveryCodeLockedUntil };
    }
    if (!order.deliveryCode || order.deliveryCode !== code) {
      const failures = order.deliveryCodeFailures + 1;
      if (failures >= DELIVERY_CODE_MAX_FAILURES) {
        const until = new Date(now.getTime() + DELIVERY_CODE_LOCK_MS);
        await tx.order.update({
          where: { id: order.id },
          data: { deliveryCodeFailures: 0, deliveryCodeLockedUntil: until },
        });
        return { kind: "locked" as const, until };
      }
      await tx.order.update({
        where: { id: order.id },
        data: { deliveryCodeFailures: failures },
      });
      return {
        kind: "wrong" as const,
        remaining: DELIVERY_CODE_MAX_FAILURES - failures,
      };
    }
    const delivered = await tx.order.update({
      where: { id: order.id },
      data: {
        status: "DELIVERED",
        deliveredAt: now,
        deliveryCodeFailures: 0,
        deliveryCodeLockedUntil: null,
      },
      include: riderOrderInclude,
    });
    return { kind: "delivered" as const, order: delivered };
  });

  if (outcome.kind === "locked") {
    throw new ApiError(429, lockedMessage(outcome.until, now), "CODE_LOCKED");
  }
  if (outcome.kind === "wrong") {
    throw new ApiError(
      400,
      `That delivery code does not match. Ask the student for the 4-digit code. ${
        outcome.remaining
      } ${outcome.remaining === 1 ? "try" : "tries"} left before a ${Math.round(
        DELIVERY_CODE_LOCK_MS / 60_000
      )}-minute lock.`,
      "BAD_CODE"
    );
  }
  await queueAndDispatchOrderNotification(outcome.order.id, "DELIVERED");
  return riderOrderView(outcome.order, { includeCustomer: false });
}

/**
 * A delivery that cannot be completed before pickup (no rider, rider cannot
 * reach the kitchen, kitchen out of food) is refunded in full through the
 * normal reject flow. After pickup the food is with the rider, so that case
 * goes to support instead of an automatic refund.
 */
export async function failDeliveryBeforePickup(
  orderId: string,
  options: {
    reason?: string;
    gateway?: NovacGateway;
    now?: Date;
  } = {}
): Promise<RefundOrderResult> {
  const order = await getDb().order.findUnique({
    where: { id: orderId },
    select: { id: true, fulfilment: true, status: true, pickedUpAt: true },
  });
  if (!order) throw new ApiError(404, "Order not found.", "NOT_FOUND");
  if (order.fulfilment !== "DELIVERY") {
    throw new ApiError(409, "This is not a delivery order.", "INVALID_STATE");
  }
  if (!["READY", "ASSIGNED"].includes(order.status) || order.pickedUpAt) {
    throw new ApiError(
      409,
      "Only a delivery that has not been picked up can fail and refund.",
      "INVALID_STATE"
    );
  }
  const result = await refundOrder(orderId, {
    source: "ADMIN",
    reason: options.reason?.trim() || "Delivery could not be completed",
    gateway: options.gateway,
    now: options.now,
  });
  await getDb().order
    .update({
      where: { id: orderId },
      data: { deliveryFailedAt: options.now ?? new Date() },
    })
    .catch(() => undefined);
  return result;
}

export interface RiderRow {
  id: string;
  name: string;
  phone: string;
  approved: boolean;
  bankCode: string | null;
  accountNumber: string | null;
  accountName: string | null;
  deliveredToday: number;
  earnedTodayKobo: number;
  unpaidKobo: number;
  activeJobs: number;
}

export interface AdminDeliveryData {
  zones: DeliveryZoneView[];
  riders: RiderRow[];
  board: Array<RiderOrderView & { riderName: string | null; assignedMinutes: number | null }>;
  riderPayouts: Array<{
    id: string;
    reference: string;
    riderName: string;
    amountKobo: number;
    status: string;
    orderCount: number;
    createdAt: string;
    completedAt: string | null;
    failureReason: string | null;
  }>;
  stats: {
    waitingForRider: number;
    activeDeliveries: number;
    deliveredToday: number;
    riderEarningsTodayKobo: number;
    unpaidRiderKobo: number;
  };
}

export async function getAdminDeliveryData(): Promise<AdminDeliveryData> {
  const db = getDb();
  const startOfToday = startOfDayLagos();
  const now = new Date();
  const [zones, riders, board, payouts, deliveredToday, unpaid, active] =
    await Promise.all([
      listAllDeliveryZones(),
      db.rider.findMany({ orderBy: [{ approved: "desc" }, { name: "asc" }] }),
      db.order.findMany({
        where: {
          fulfilment: "DELIVERY",
          status: { in: ["READY", "ASSIGNED", "PICKED_UP"] },
        },
        include: {
          ...riderOrderInclude,
          rider: { select: { name: true } },
        },
        orderBy: { createdAt: "asc" },
        take: 60,
      }),
      db.riderPayout.findMany({
        orderBy: { createdAt: "desc" },
        take: 12,
        include: { rider: { select: { name: true } } },
      }),
      db.order.findMany({
        where: {
          fulfilment: "DELIVERY",
          status: "DELIVERED",
          deliveredAt: { gte: startOfToday },
        },
        select: {
          riderId: true,
          deliveryFeeKobo: true,
        },
      }),
      db.order.groupBy({
        by: ["riderId"],
        where: {
          fulfilment: "DELIVERY",
          status: "DELIVERED",
          riderPayoutId: null,
          riderId: { not: null },
        },
        _sum: { deliveryFeeKobo: true },
      }),
      db.order.groupBy({
        by: ["riderId"],
        where: {
          fulfilment: "DELIVERY",
          status: { in: ["ASSIGNED", "PICKED_UP"] },
          riderId: { not: null },
        },
        _count: { _all: true },
      }),
    ]);

  const unpaidByRider = new Map(
    unpaid.map((row) => [row.riderId ?? "", row._sum.deliveryFeeKobo ?? 0])
  );
  const activeByRider = new Map(
    active.map((row) => [row.riderId ?? "", row._count._all])
  );
  const riderRows: RiderRow[] = riders.map((rider) => {
    const today = deliveredToday.filter((order) => order.riderId === rider.id);
    return {
      id: rider.id,
      name: rider.name,
      phone: rider.phone,
      approved: rider.approved,
      bankCode: rider.bankCode,
      accountNumber: rider.accountNumber,
      accountName: rider.accountName,
      deliveredToday: today.length,
      earnedTodayKobo: today.reduce((sum, order) => sum + order.deliveryFeeKobo, 0),
      unpaidKobo: unpaidByRider.get(rider.id) ?? 0,
      activeJobs: activeByRider.get(rider.id) ?? 0,
    };
  });

  return {
    zones,
    riders: riderRows,
    board: board.map((order) => ({
      ...riderOrderView(order, { includeCustomer: true, now }),
      riderName: order.rider?.name ?? null,
      assignedMinutes: order.assignedAt
        ? Math.max(
            0,
            Math.floor((now.getTime() - order.assignedAt.getTime()) / 60_000)
          )
        : null,
    })),
    riderPayouts: payouts.map((payout) => ({
      id: payout.id,
      reference: payout.reference,
      riderName: payout.rider.name,
      amountKobo: payout.amountKobo,
      status: payout.status,
      orderCount: payout.orderIds.length,
      createdAt: payout.createdAt.toISOString(),
      completedAt: payout.completedAt?.toISOString() ?? null,
      failureReason: payout.failureReason,
    })),
    stats: {
      waitingForRider: board.filter((order) => order.status === "READY").length,
      activeDeliveries: board.filter((order) => order.status !== "READY").length,
      deliveredToday: deliveredToday.length,
      riderEarningsTodayKobo: deliveredToday.reduce(
        (sum, order) => sum + order.deliveryFeeKobo,
        0
      ),
      unpaidRiderKobo: [...unpaidByRider.values()].reduce(
        (sum, amount) => sum + amount,
        0
      ),
    },
  };
}
