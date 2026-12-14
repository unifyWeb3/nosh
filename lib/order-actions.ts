import { ApiError } from "@/lib/api";
import { getDb } from "@/lib/db";
import { queueAndDispatchOrderNotification } from "@/lib/notifications";

export async function acceptOrder(vendorId: string, orderId: string) {
  const updated = await getDb().$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${orderId} FOR UPDATE`;
    const order = await tx.order.findFirst({
      where: { id: orderId, vendorId },
      include: { vendor: { select: { kind: true } } },
    });
    if (!order) throw new ApiError(404, "Order not found.", "NOT_FOUND");
    if (order.vendor.kind === "TRANSPORT") {
      throw new ApiError(
        409,
        "Tickets are issued automatically once payment is verified.",
        "INVALID_STATE"
      );
    }
    if (order.status !== "PAID") {
      throw new ApiError(
        409,
        "Only a newly paid order can be accepted.",
        "INVALID_STATE"
      );
    }
    return tx.order.update({
      where: { id: order.id },
      data: { status: "ACCEPTED", acceptedAt: new Date() },
    });
  });
  await queueAndDispatchOrderNotification(updated.id, "ACCEPTED");
  return updated;
}

export async function markOrderReady(vendorId: string, orderId: string) {
  const updated = await getDb().$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${orderId} FOR UPDATE`;
    const order = await tx.order.findFirst({
      where: { id: orderId, vendorId },
      include: { vendor: { select: { kind: true } } },
    });
    if (!order) throw new ApiError(404, "Order not found.", "NOT_FOUND");
    if (order.vendor.kind === "TRANSPORT") {
      throw new ApiError(
        409,
        "Tickets are boarded with the ticket code, not marked ready.",
        "INVALID_STATE"
      );
    }
    if (order.status !== "ACCEPTED") {
      throw new ApiError(
        409,
        "Accept the order before marking it ready.",
        "INVALID_STATE"
      );
    }
    return tx.order.update({
      where: { id: order.id },
      data: { status: "READY", readyAt: new Date() },
    });
  });
  await queueAndDispatchOrderNotification(updated.id, "READY");
  return updated;
}

export async function collectOrderByCode(vendorId: string, rawCode: string) {
  const code = rawCode.trim().toUpperCase();
  const vendor = await getDb().vendor.findUnique({
    where: { id: vendorId },
    select: { kind: true },
  });
  if (!vendor) throw new ApiError(404, "Vendor not found.", "NOT_FOUND");
  const ticketMode = vendor.kind === "TRANSPORT";
  const expectedStatus = ticketMode ? "ACCEPTED" : "READY";

  const ready = await getDb().order.findFirst({
    where: {
      vendorId,
      pickupCode: code,
      status: expectedStatus,
      fulfilment: "PICKUP",
    },
    select: { id: true },
  });
  if (!ready) {
    throw new ApiError(
      404,
      ticketMode
        ? "No unused ticket matches that code. It may already be boarded."
        : "No ready order matches that pickup code. It may already be collected.",
      "BAD_CODE"
    );
  }

  return getDb().$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${ready.id} FOR UPDATE`;
    const fresh = await tx.order.findFirst({
      where: { id: ready.id, vendorId },
    });
    if (!fresh || fresh.status !== expectedStatus || fresh.fulfilment !== "PICKUP") {
      throw new ApiError(
        409,
        ticketMode
          ? "That ticket is no longer valid. It may already be boarded."
          : "That pickup code is no longer ready. It may already be collected.",
        "ALREADY_COLLECTED"
      );
    }
    return tx.order.update({
      where: { id: fresh.id },
      data: { status: "COLLECTED", collectedAt: new Date() },
    });
  });
}
