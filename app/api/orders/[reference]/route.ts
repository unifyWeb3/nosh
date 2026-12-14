import { NextResponse } from "next/server";
import { jsonError } from "@/lib/api";
import { autoRejectOrderIfStale } from "@/lib/auto-reject";
import { orderTimeline, serializeOrder } from "@/lib/order-view";
import { getOrderByReference } from "@/lib/order-queries";
import { isCheckoutRedirectReturn, syncPaymentForOrderPoll } from "@/lib/payments";
import { expireOrderIfUncollected } from "@/lib/expiry";
import { expireUnusedTickets } from "@/lib/tickets";
import { syncPendingRefunds } from "@/lib/refunds";
import { syncPendingDeliveryRefunds } from "@/lib/delivery";
import { dispatchNotificationsForOrder } from "@/lib/notifications";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ reference: string }> }
) {
  try {
    const { reference } = await context.params;
    const url = new URL(request.url);
    const redirectSource = isCheckoutRedirectReturn(
      {
        source: url.searchParams.get("source"),
        reference: url.searchParams.get("reference"),
        status: url.searchParams.get("status"),
      },
      reference
    );

    let order = await getOrderByReference(reference);
    if (!order) {
      return NextResponse.json(
        { error: "No order found for that reference.", code: "NOT_FOUND" },
        { status: 404 }
      );
    }

    if (order.payment && !["REFUNDED", "REVERSED"].includes(order.payment.status)) {
      // Verify-first polling, but never before checkout returns: the gated
      // helper verifies only after a redirect return, a received webhook, or
      // an earlier post-payment Verify (payment no longer INITIATED). The
      // service throttles POLL to once every 10 s; a return from checkout
      // uses the REDIRECT source and is never throttled.
      await syncPaymentForOrderPoll(reference, {
        paymentStatus: order.payment.status,
        redirectSource,
      }).catch((error) => {
        console.error("[orders] verify failed", error);
      });
    }

    order = await getOrderByReference(reference);
    if (!order) {
      return NextResponse.json({ error: "Order not found." }, { status: 404 });
    }

    if (order.status === "PAID" && order.paidAt) {
      const rejected = await autoRejectOrderIfStale(order.id).catch(() => false);
      if (rejected) {
        order = await getOrderByReference(reference);
      }
    }

    if (order?.status === "READY") {
      const expired = await expireOrderIfUncollected(order.id).catch(() => false);
      if (expired) order = (await getOrderByReference(reference)) ?? order;
    }

    // Unused tickets are refunded at the end of their travel day. This poll is
    // one of the lazy enforcement points, so a student opening the ticket
    // after midnight sees the refund start without waiting for a worker.
    const ticketExpired = await expireUnusedTickets({ limit: 5 })
      .then((ids) => (order ? ids.includes(order.id) : false))
      .catch((error) => {
        console.error("[orders] ticket expiry failed", error);
        return false;
      });
    if (ticketExpired) {
      order = (await getOrderByReference(reference)) ?? order;
    }

    if (
      order?.payment?.refunds?.some(
        (refund) => refund.status === "PENDING" && refund.kind === "FULL"
      )
    ) {
      await syncPendingRefunds({ paymentId: order.payment.id }).catch((error) => {
        console.error("[orders] pending-refund sync failed", error);
      });
      order = (await getOrderByReference(reference)) ?? order;
    }
    if (
      order?.payment?.refunds?.some(
        (refund) => refund.status === "PENDING" && refund.kind === "PARTIAL"
      )
    ) {
      await syncPendingDeliveryRefunds({ limit: 5 }).catch((error) => {
        console.error("[orders] partial-refund sync failed", error);
      });
      order = (await getOrderByReference(reference)) ?? order;
    }

    if (!order) {
      return NextResponse.json({ error: "Order not found." }, { status: 404 });
    }

    await dispatchNotificationsForOrder(order.id).catch((error) => {
      console.error("[orders] notification dispatch failed", error);
    });

    const view = serializeOrder(order);
    return NextResponse.json({
      order: view,
      timeline: orderTimeline(view),
    });
  } catch (error) {
    return jsonError(error);
  }
}
