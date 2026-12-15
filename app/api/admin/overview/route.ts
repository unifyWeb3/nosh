import { NextResponse } from "next/server";
import { jsonError } from "@/lib/api";
import { autoRejectStaleOrders } from "@/lib/auto-reject";
import { getDb } from "@/lib/db";
import { formatNaira } from "@/lib/money";
import { orderInclude } from "@/lib/order-queries";
import { serializeOrder } from "@/lib/order-view";
import { getPlatformFeeKobo } from "@/lib/settings";
import { expireUncollectedOrders } from "@/lib/expiry";
import { expireUnusedTickets } from "@/lib/tickets";
import { syncPendingRefunds } from "@/lib/refunds";
import { processPendingNotifications } from "@/lib/notifications";
import { emailProviderConfigured, getEmailProvider, getNotificationFromEmail } from "@/lib/env";
import { requireAdminApi } from "@/lib/session";
import { startOfDayLagos } from "@/lib/time";
import { extractWebhookReference } from "@/lib/webhooks";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await requireAdminApi();

    // Admin page load is one of the lazy enforcement points for the
    // 10-minute accept rule.
    await autoRejectStaleOrders({ limit: 20 }).catch((error) => {
      console.error("[admin] auto-reject failed", error);
    });

    // Lazily reconcile refunds Novac accepted asynchronously (PENDING at
    // submission, settled later) so the ledger reaches REFUNDED.
    await syncPendingRefunds({ limit: 10 }).catch((error) => {
      console.error("[admin] pending-refund sync failed", error);
    });

    await expireUncollectedOrders({ limit: 50 }).catch((error) => {
      console.error("[admin] expiry failed", error);
    });

    await expireUnusedTickets({ limit: 50 }).catch((error) => {
      console.error("[admin] ticket expiry failed", error);
    });

    // One of the lazy dispatch points for queued order notifications.
    await processPendingNotifications({ limit: 10 }).catch((error) => {
      console.error("[admin] notification dispatch failed", error);
    });

    const db = getDb();
    const startOfToday = startOfDayLagos();

    // Email failures are surfaced here, not just in the server console, so an
    // unverified sender is noticed before students miss their codes.
    const [failedEmails, lastEmailFailure] = await Promise.all([
      db.notification.count({ where: { channel: "EMAIL", status: "FAILED" } }),
      db.notification.findFirst({
        where: { channel: "EMAIL", status: "FAILED" },
        orderBy: { updatedAt: "desc" },
        select: { error: true, recipient: true, updatedAt: true },
      }),
    ]);
    const emailFrom = getNotificationFromEmail();
    const emailHealth = {
      configured: emailProviderConfigured(),
      provider: getEmailProvider(),
      sandboxSender: Boolean(
        getEmailProvider() === "resend" &&
          emailFrom &&
          /@resend\.dev/i.test(emailFrom)
      ),
      failedCount: failedEmails,
      lastFailure: lastEmailFailure
        ? {
            error: lastEmailFailure.error,
            at: lastEmailFailure.updatedAt.toISOString(),
          }
        : null,
    };

    const [vendors, orders, payouts, paidToday, unpaid, openVendors, settingsRow, webhookEvents, notificationEvents, staff, sessions] =
      await Promise.all([
        db.vendor.findMany({
          orderBy: { name: "asc" },
          select: {
            id: true,
            slug: true,
            name: true,
            kind: true,
            location: true,
            isOpen: true,
            prepMinutes: true,
            opensAtMinutes: true,
            closesAtMinutes: true,
            payoutBankCode: true,
            payoutAccountNumber: true,
            payoutAccountName: true,
            splitReferenceCode: true,
            menuItems: {
              orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
              include: {
                modifiers: { orderBy: [{ sortOrder: "asc" }, { name: "asc" }] },
              },
            },
          },
        }),
        db.order.findMany({
          orderBy: { createdAt: "desc" },
          take: 40,
          include: orderInclude,
        }),
        db.payout.findMany({
          orderBy: { createdAt: "desc" },
          take: 12,
          include: { vendor: { select: { name: true } } },
        }),
        db.order.aggregate({
          where: {
            paidAt: { gte: startOfToday },
            status: { in: ["PAID", "ACCEPTED", "READY", "COLLECTED", "REJECTED", "REFUNDED"] },
          },
          _sum: { totalKobo: true, platformFeeKobo: true },
          _count: { _all: true },
        }),
        db.order.aggregate({
          where: {
            status: { in: ["COLLECTED", "EXPIRED"] },
            payoutId: null,
            splitSettled: false,
          },
          _sum: { subtotalKobo: true },
        }),
        db.vendor.count({ where: { isOpen: true } }),
        db.setting.findUnique({ where: { key: "platformFeeKobo" } }),
        db.webhookEvent.findMany({
          orderBy: { receivedAt: "desc" },
          take: 15,
          select: {
            id: true,
            receivedAt: true,
            processedAt: true,
            sourceIp: true,
            ipAllowed: true,
            result: true,
            body: true,
          },
        }),
        db.notification.findMany({
          orderBy: { createdAt: "desc" },
          take: 15,
          select: {
            id: true,
            channel: true,
            event: true,
            recipient: true,
            status: true,
            provider: true,
            error: true,
            attempts: true,
            createdAt: true,
            sentAt: true,
            order: { select: { reference: true } },
          },
        }),
        db.vendorStaff.findMany({
          orderBy: { name: "asc" },
          select: {
            id: true,
            name: true,
            phone: true,
            role: true,
            links: {
              select: {
                vendor: { select: { id: true, name: true, slug: true } },
              },
            },
          },
        }),
        db.vendorSession.findMany({
          where: { expiresAt: { gt: new Date() } },
          orderBy: { createdAt: "desc" },
          select: {
            id: true,
            createdAt: true,
            expiresAt: true,
            staff: { select: { id: true, name: true, phone: true } },
            activeVendor: { select: { id: true, name: true } },
          },
        }),
      ]);

    return NextResponse.json({
      stats: {
        paidOrdersToday: paidToday._count._all,
        paidVolumeTodayKobo: paidToday._sum.totalKobo ?? 0,
        feesTodayKobo: paidToday._sum.platformFeeKobo ?? 0,
        unpaidPayoutsKobo: unpaid._sum.subtotalKobo ?? 0,
        openVendors,
        totalVendors: vendors.length,
      },
      vendors,
      orders: orders.map((order) =>
        serializeOrder(order, { includeDeliveryCode: false })
      ),
      payouts: payouts.map((payout) => ({
        id: payout.id,
        reference: payout.reference,
        vendorName: payout.vendor.name,
        amountKobo: payout.amountKobo,
        status: payout.status,
        orderCount: payout.orderIds.length,
        narration: payout.narration,
        failureReason: payout.failureReason,
        createdAt: payout.createdAt.toISOString(),
        completedAt: payout.completedAt?.toISOString() ?? null,
      })),
      staff: staff.map((row) => ({
        id: row.id,
        name: row.name,
        phone: row.phone,
        role: row.role,
        kitchens: row.links.map((link) => link.vendor),
      })),
      sessions: sessions.map((row) => ({
        id: row.id,
        staffId: row.staff.id,
        staffName: row.staff.name,
        staffPhone: row.staff.phone,
        vendorId: row.activeVendor.id,
        vendorName: row.activeVendor.name,
        createdAt: row.createdAt.toISOString(),
        expiresAt: row.expiresAt.toISOString(),
      })),
      platformFee: {
        kobo: await getPlatformFeeKobo(),
        label: formatNaira(await getPlatformFeeKobo()),
        source: settingsRow ? "setting" : "env",
      },
      webhooks: webhookEvents.map((event) => ({
        id: event.id,
        reference: extractWebhookReference(event.body),
        receivedAt: event.receivedAt.toISOString(),
        processedAt: event.processedAt?.toISOString() ?? null,
        sourceIp: event.sourceIp,
        ipAllowed: event.ipAllowed,
        result: event.result,
      })),
      emailHealth,
      notifications: notificationEvents.map((notification) => ({
        id: notification.id,
        reference: notification.order.reference,
        channel: notification.channel,
        event: notification.event,
        recipient: notification.recipient,
        status: notification.status,
        provider: notification.provider,
        error: notification.error,
        attempts: notification.attempts,
        createdAt: notification.createdAt.toISOString(),
        sentAt: notification.sentAt?.toISOString() ?? null,
      })),
    });
  } catch (error) {
    return jsonError(error);
  }
}
