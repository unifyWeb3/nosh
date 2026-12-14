import { ApiError } from "@/lib/api";
import { getDb } from "@/lib/db";
import { queueAndDispatchOrderNotification } from "@/lib/notifications";

export async function acceptOrder(vendorId: string, orderId: string) {
  const updated = await getDb().$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${orderId} FOR UPDATE`;
    const order = await tx.order.findFirst({ where: { id: orderId, vendorId } });
    if (!order) throw new ApiError(404, "Order not found.", "NOT_FOUND");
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
    const order = await tx.order.findFirst({ where: { id: orderId, vendorId } });
    if (!order) throw new ApiError(404, "Order not found.", "NOT_FOUND");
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
  const ready = await getDb().order.findFirst({
    where: {
      vendorId,
      pickupCode: code,
      status: "READY",
      fulfilment: "PICKUP",
    },
    select: { id: true },
  });
  if (!ready) {
    throw new ApiError(
      404,
      "No ready order matches that pickup code. It may already be collected.",
      "BAD_CODE"
    );
  }

  return getDb().$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${ready.id} FOR UPDATE`;
    const fresh = await tx.order.findFirst({
      where: { id: ready.id, vendorId },
    });
    if (!fresh || fresh.status !== "READY" || fresh.fulfilment !== "PICKUP") {
      throw new ApiError(
        409,
        "That pickup code is no longer ready. It may already be collected.",
        "ALREADY_COLLECTED"
      );
    }
    return tx.order.update({
      where: { id: fresh.id },
      data: { status: "COLLECTED", collectedAt: new Date() },
    });
  });
}
