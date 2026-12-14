import { getDb } from "@/lib/db";
import { readyExpiresAt } from "@/lib/order-policy";
import { queueAndDispatchOrderNotification } from "@/lib/notifications";

/**
 * Lazy expiry for READY orders nobody collected. The food was made, so this is
 * not a refund: the order closes as EXPIRED and the kitchen is still settled
 * the subtotal. Runs where the 10 minute accept rule already runs (vendor
 * dashboard, order poll, admin overview, cron).
 */
export async function expireUncollectedOrders(
  options: { now?: Date; vendorId?: string; limit?: number } = {}
): Promise<string[]> {
  const now = options.now ?? new Date();
  const db = getDb();
  const candidates = await db.order.findMany({
    where: {
      status: "READY",
      fulfilment: "PICKUP",
      readyAt: { not: null },
      ...(options.vendorId ? { vendorId: options.vendorId } : {}),
    },
    select: { id: true, readyAt: true },
    orderBy: { readyAt: "asc" },
    take: options.limit ?? 50,
  });

  const expired: string[] = [];
  for (const candidate of candidates) {
    if (!candidate.readyAt) continue;
    if (readyExpiresAt(candidate.readyAt).getTime() > now.getTime()) continue;
    const updated = await db.order.updateMany({
      where: { id: candidate.id, status: "READY" },
      data: { status: "EXPIRED", expiredAt: now },
    });
    if (updated.count === 1) {
      expired.push(candidate.id);
      await queueAndDispatchOrderNotification(candidate.id, "EXPIRED");
    }
  }
  return expired;
}

export async function expireOrderIfUncollected(
  orderId: string,
  now: Date = new Date()
): Promise<boolean> {
  const order = await getDb().order.findUnique({
    where: { id: orderId },
    select: { status: true, fulfilment: true, readyAt: true, vendorId: true },
  });
  if (
    !order ||
    order.status !== "READY" ||
    order.fulfilment !== "PICKUP" ||
    !order.readyAt
  ) {
    return false;
  }
  if (readyExpiresAt(order.readyAt).getTime() > now.getTime()) return false;
  const expired = await expireUncollectedOrders({ now, vendorId: order.vendorId });
  return expired.length > 0;
}
