import { NextResponse } from "next/server";
import { jsonError } from "@/lib/api";
import { autoRejectStaleOrders } from "@/lib/auto-reject";
import { expireUncollectedOrders } from "@/lib/expiry";
import { getDb } from "@/lib/db";
import { serializeOrder } from "@/lib/order-view";
import { orderInclude } from "@/lib/order-queries";
import { requireVendorApi } from "@/lib/session";
import { expireUnusedTickets } from "@/lib/tickets";
import { startOfDayLagos } from "@/lib/time";
import { averageAcceptSeconds, percentChange } from "@/lib/vendor-insights";

export const dynamic = "force-dynamic";

const VISIBLE_STATUSES = [
  "PAID",
  "ACCEPTED",
  "READY",
  "ASSIGNED",
  "PICKED_UP",
  "DELIVERED",
  "COLLECTED",
  "EXPIRED",
  "REJECTED",
  "REFUNDED",
] as const;

export async function GET() {
  try {
    const session = await requireVendorApi();
    const vendor = await getDb().vendor.findUnique({
      where: { id: session.vendorId },
    });
    if (!vendor) {
      return NextResponse.json({ error: "Vendor not found." }, { status: 404 });
    }

    await autoRejectStaleOrders({ vendorId: vendor.id, limit: 20 });
    await expireUncollectedOrders({ vendorId: vendor.id }).catch((error) => {
      console.error("[vendor] expiry failed", error);
    });
    await expireUnusedTickets({ vendorId: vendor.id }).catch((error) => {
      console.error("[vendor] ticket expiry failed", error);
    });

    const db = getDb();
    const now = new Date();
    const startOfToday = startOfDayLagos(now);
    const startOfYesterday = new Date(startOfToday.getTime() - 24 * 60 * 60 * 1000);
    const sameTimeYesterday = new Date(
      startOfYesterday.getTime() + (now.getTime() - startOfToday.getTime())
    );
    const [orders, payouts, todayAgg, unpaidAgg, todayOrdersAgg, yesterdayAgg, acceptedToday, ratingAgg] =
      await Promise.all([
        db.order.findMany({
          where: {
            vendorId: vendor.id,
            status: { in: [...VISIBLE_STATUSES] },
          },
          include: orderInclude,
          orderBy: { createdAt: "desc" },
          take: 100,
        }),
        db.payout.findMany({
          where: { vendorId: vendor.id },
          orderBy: { createdAt: "desc" },
          take: 10,
        }),
        db.order.aggregate({
          where: {
            vendorId: vendor.id,
            OR: [
              { status: "COLLECTED", collectedAt: { gte: startOfToday } },
              { status: "DELIVERED", deliveredAt: { gte: startOfToday } },
            ],
          },
          _sum: { subtotalKobo: true },
          _count: { _all: true },
        }),
        db.order.aggregate({
          where: {
            vendorId: vendor.id,
            status: { in: ["COLLECTED", "EXPIRED", "DELIVERED"] },
            payoutId: null,
            splitSettled: false,
          },
          _sum: { subtotalKobo: true },
        }),
        db.order.aggregate({
          where: {
            vendorId: vendor.id,
            status: {
              in: [
                "PAID",
                "ACCEPTED",
                "READY",
                "ASSIGNED",
                "PICKED_UP",
                "DELIVERED",
                "COLLECTED",
              ],
            },
            paidAt: { gte: startOfToday, lte: now },
          },
          _sum: { subtotalKobo: true },
          _count: { _all: true },
        }),
        db.order.aggregate({
          where: {
            vendorId: vendor.id,
            OR: [
              {
                status: "COLLECTED",
                collectedAt: { gte: startOfYesterday, lt: sameTimeYesterday },
              },
              {
                status: "DELIVERED",
                deliveredAt: { gte: startOfYesterday, lt: sameTimeYesterday },
              },
            ],
          },
          _sum: { subtotalKobo: true },
        }),
        db.order.findMany({
          where: {
            vendorId: vendor.id,
            acceptedAt: { gte: startOfToday },
            paidAt: { not: null },
          },
          select: { paidAt: true, acceptedAt: true },
          take: 300,
        }),
        db.rating.aggregate({
          where: { order: { vendorId: vendor.id } },
          _avg: { stars: true },
          _count: { _all: true },
        }),
      ]);

    const todayTakingsKobo = todayAgg._sum.subtotalKobo ?? 0;
    const todayCollectedCount = todayAgg._count._all;
    const todayOrderCount = todayOrdersAgg._count._all;
    const todayOrderValueKobo = todayOrdersAgg._sum.subtotalKobo ?? 0;
    const yesterdayTakingsKobo = yesterdayAgg._sum.subtotalKobo ?? 0;

    return NextResponse.json({
      staff: { name: session.staffName, role: session.role },
      kitchens: session.kitchens,
      vendor: {
        id: vendor.id,
        slug: vendor.slug,
        name: vendor.name,
        kind: vendor.kind,
        location: vendor.location,
        isOpen: vendor.isOpen,
        prepMinutes: vendor.prepMinutes,
        opensAtMinutes: vendor.opensAtMinutes,
        closesAtMinutes: vendor.closesAtMinutes,
        hasPayoutDetails: Boolean(
          vendor.payoutBankCode && vendor.payoutAccountNumber
        ),
      },
      stats: {
        todayTakingsKobo,
        todayCollectedCount,
        unpaidCollectedKobo: unpaidAgg._sum.subtotalKobo ?? 0,
        todayOrderCount,
        todayOrderValueKobo,
        averageOrderKobo:
          todayOrderCount > 0
            ? Math.round(todayOrderValueKobo / todayOrderCount)
            : 0,
        averageAcceptSeconds: averageAcceptSeconds(acceptedToday),
        yesterdayTakingsKobo,
        takingsChangePct: percentChange(todayTakingsKobo, yesterdayTakingsKobo),
        ratingAverage: ratingAgg._avg.stars
          ? Math.round(ratingAgg._avg.stars * 10) / 10
          : null,
        ratingCount: ratingAgg._count._all,
      },
      orders: orders.map((order) =>
        serializeOrder(order, { includeDeliveryCode: false })
      ),
      payouts: payouts.map((payout) => ({
        id: payout.id,
        reference: payout.reference,
        amountKobo: payout.amountKobo,
        status: payout.status,
        orderCount: payout.orderIds.length,
        createdAt: payout.createdAt.toISOString(),
        completedAt: payout.completedAt?.toISOString() ?? null,
        failureReason: payout.failureReason,
      })),
    });
  } catch (error) {
    return jsonError(error);
  }
}
