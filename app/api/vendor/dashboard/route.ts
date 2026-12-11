import { NextResponse } from "next/server";
import { jsonError } from "@/lib/api";
import { autoRejectStaleOrders } from "@/lib/auto-reject";
import { getDb } from "@/lib/db";
import { serializeOrder } from "@/lib/order-view";
import { orderInclude } from "@/lib/order-queries";
import { requireVendorApi } from "@/lib/session";
import { startOfDayLagos } from "@/lib/time";

export const dynamic = "force-dynamic";

const VISIBLE_STATUSES = [
  "PAID",
  "ACCEPTED",
  "READY",
  "COLLECTED",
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

    const db = getDb();
    const startOfToday = startOfDayLagos();
    const [orders, payouts, todayAgg, unpaidAgg] = await Promise.all([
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
          status: "COLLECTED",
          collectedAt: { gte: startOfToday },
        },
        _sum: { subtotalKobo: true },
        _count: { _all: true },
      }),
      db.order.aggregate({
        where: {
          vendorId: vendor.id,
          status: "COLLECTED",
          payoutId: null,
          splitSettled: false,
        },
        _sum: { subtotalKobo: true },
      }),
    ]);

    return NextResponse.json({
      vendor: {
        id: vendor.id,
        slug: vendor.slug,
        name: vendor.name,
        location: vendor.location,
        isOpen: vendor.isOpen,
        prepMinutes: vendor.prepMinutes,
        hasPayoutDetails: Boolean(
          vendor.payoutBankCode && vendor.payoutAccountNumber
        ),
      },
      stats: {
        todayTakingsKobo: todayAgg._sum.subtotalKobo ?? 0,
        todayCollectedCount: todayAgg._count._all,
        unpaidCollectedKobo: unpaidAgg._sum.subtotalKobo ?? 0,
      },
      orders: orders.map(serializeOrder),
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
