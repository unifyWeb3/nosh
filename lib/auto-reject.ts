import { getDb } from "@/lib/db";
import { novacGateway, type NovacGateway } from "@/lib/novac";
import { AUTO_REJECT_AFTER_MS } from "@/lib/order-policy";
import { refundOrder, type RefundSource } from "@/lib/refunds";

export { AUTO_REJECT_AFTER_MS };

/**
 * Lazy 10-minute rule. It runs when the vendor dashboard, the student order
 * page or the admin page is opened, plus the optional cron endpoint. There is
 * no always-on worker on the free Vercel tier, so this is intentionally lazy.
 */
export async function autoRejectStaleOrders(options: {
  gateway?: NovacGateway;
  now?: Date;
  vendorId?: string;
  limit?: number;
  source?: RefundSource;
} = {}): Promise<
  Array<{
    orderId: string;
    ok: boolean;
    simulated: boolean;
    error: string | null;
  }>
> {
  const now = options.now ?? new Date();
  const cutoff = new Date(now.getTime() - AUTO_REJECT_AFTER_MS);
  const orders = await getDb().order.findMany({
    where: {
      status: "PAID",
      paidAt: { lt: cutoff },
      ...(options.vendorId ? { vendorId: options.vendorId } : {}),
    },
    orderBy: { paidAt: "asc" },
    take: options.limit ?? 20,
    select: { id: true },
  });

  const results = [];
  for (const order of orders) {
    const result = await refundOrder(order.id, {
      source: "AUTO",
      reason: "No vendor response within 10 minutes",
      gateway: options.gateway ?? novacGateway,
      now,
    });
    results.push({
      orderId: order.id,
      ok: result.ok,
      simulated: result.simulated,
      error: result.error,
    });
  }
  return results;
}

export async function autoRejectOrderIfStale(
  orderId: string,
  options: { gateway?: NovacGateway; now?: Date } = {}
): Promise<boolean> {
  const now = options.now ?? new Date();
  const order = await getDb().order.findUnique({
    where: { id: orderId },
    select: { status: true, paidAt: true },
  });
  if (!order || order.status !== "PAID" || !order.paidAt) return false;
  if (now.getTime() - order.paidAt.getTime() < AUTO_REJECT_AFTER_MS) return false;

  await refundOrder(orderId, {
    source: "AUTO",
    reason: "No vendor response within 10 minutes",
    gateway: options.gateway ?? novacGateway,
    now,
  });
  return true;
}
