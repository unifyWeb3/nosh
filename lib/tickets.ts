import { getDb } from "@/lib/db";
import { ticketValidUntil } from "@/lib/order-policy";
import type { NovacGateway } from "@/lib/novac";
import { refundOrder } from "@/lib/refunds";

/**
 * Close and refund transport tickets that were never boarded. A ticket is
 * valid on the Lagos day it was paid for; once 11:58 PM passes, the unused
 * ticket goes through the same refund path as a rejected order. Used tickets
 * are COLLECTED and never reach this function.
 *
 * Runs where the other lazy jobs run: order poll, vendor dashboard, admin
 * overview and the cron endpoint. No always-on worker is required.
 */
export async function expireUnusedTickets(
  options: {
    now?: Date;
    vendorId?: string;
    limit?: number;
    gateway?: NovacGateway;
  } = {}
): Promise<string[]> {
  const now = options.now ?? new Date();
  const db = getDb();
  const candidates = await db.order.findMany({
    where: {
      vendor: { kind: "TRANSPORT" },
      status: { in: ["PAID", "ACCEPTED"] },
      paidAt: { not: null },
      expiredAt: null,
      ...(options.vendorId ? { vendorId: options.vendorId } : {}),
    },
    select: { id: true, paidAt: true },
    orderBy: { paidAt: "asc" },
    take: options.limit ?? 50,
  });

  const expired: string[] = [];
  for (const candidate of candidates) {
    if (!candidate.paidAt) continue;
    if (ticketValidUntil(candidate.paidAt).getTime() > now.getTime()) continue;

    const marked = await db.order.updateMany({
      where: {
        id: candidate.id,
        status: { in: ["PAID", "ACCEPTED"] },
        expiredAt: null,
      },
      data: { expiredAt: now },
    });
    if (marked.count !== 1) continue;

    expired.push(candidate.id);
    await refundOrder(candidate.id, {
      source: "AUTO",
      reason: "Ticket not used by the end of the day",
      now,
      gateway: options.gateway,
    }).catch((error) => {
      console.error("[tickets] refund failed", candidate.id, error);
    });
  }
  return expired;
}
