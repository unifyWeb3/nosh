"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { formatNaira } from "@/lib/money";
import { collectionWindow } from "@/lib/order-policy";
import { rememberOrder } from "@/lib/my-orders";
import {
  buildOrderUpdateMessage,
  buildSmsLink,
  buildWhatsAppLink,
  pickupLabel,
} from "@/lib/notification-copy";
import { formatDateTimeLagos, formatTimeLagos } from "@/lib/time";

export interface OrderView {
  id: string;
  reference: string;
  status: string;
  vendor: {
    id: string;
    slug: string;
    name: string;
    kind?: "KITCHEN" | "TRANSPORT";
    location: string;
    prepMinutes: number;
  };
  items: Array<{
    menuItemId: string;
    name: string;
    priceKobo: number;
    quantity: number;
    modifiers: Array<{ modifierId: string; name: string; priceKobo: number }>;
  }>;
  specialInstructions: string | null;
  collectorName: string | null;
  expiredAt: string | null;
  rating: { stars: number; comment: string | null; createdAt: string } | null;
  customer: { name: string; phone: string; email: string };
  pickupSlot: string;
  pickupCode: string;
  fulfilment: "PICKUP" | "DELIVERY";
  deliveryZoneName: string | null;
  deliveryFeeKobo: number;
  deliveryFeeRefundedKobo: number;
  deliveryLandmark: string | null;
  deliveryCode: string | null;
  deliveryKeepWaitingUntil: string | null;
  deliveryOffer: {
    available: boolean;
    minutesWaiting: number | null;
    waitUntil: string | null;
  };
  rider: { id: string; name: string; phone: string | null } | null;
  subtotalKobo: number;
  platformFeeKobo: number;
  totalKobo: number;
  splitSettled: boolean;
  createdAt: string;
  paidAt: string | null;
  acceptedAt: string | null;
  readyAt: string | null;
  assignedAt: string | null;
  pickedUpAt: string | null;
  deliveredAt: string | null;
  deliveryFailedAt: string | null;
  collectedAt: string | null;
  rejectedAt: string | null;
  refundedAt: string | null;
  rejectionReason: string | null;
  payment: {
    reference: string;
    status: string;
    channel: string | null;
    novacFee: number;
    verifiedAt: string | null;
    lastVerifyAt: string | null;
    lastVerifyError: string | null;
    events: Array<{
      fromStatus: string | null;
      toStatus: string;
      source: string;
      createdAt: string;
    }>;
  } | null;
  refunds: Array<{
    reference: string;
    status: string;
    amountKobo: number;
    createdAt: string;
  }>;
}

export interface TimelineEntry {
  key: string;
  label: string;
  at: string | null;
  state: "done" | "active" | "failed" | "pending";
  note?: string;
}

const FINAL = new Set([
  "COLLECTED",
  "DELIVERED",
  "EXPIRED",
  "REFUNDED",
  "PAYMENT_FAILED",
  "ABANDONED",
]);

const STATUS_COPY: Record<
  string,
  { label: string; tone: string; blurb: string }
> = {
  AWAITING_PAYMENT: {
    label: "Awaiting payment",
    tone: "border-gold/40 bg-gold/10 text-[#7c5c1d]",
    blurb: "We have not received a verified payment yet. This page refreshes itself.",
  },
  PAID: {
    label: "Paid · waiting for kitchen",
    tone: "border-leaf/35 bg-leaf/10 text-forest",
    blurb: "Payment verified with Novac. The kitchen has 10 minutes to accept.",
  },
  ACCEPTED: {
    label: "Accepted",
    tone: "border-leaf/35 bg-leaf/10 text-forest",
    blurb: "The kitchen is cooking. Head over when it is ready.",
  },
  READY: {
    label: "Ready",
    tone: "border-forest/30 bg-forest text-paper",
    blurb:
      "The kitchen has finished your order. If it is pickup, show your code at the counter. If it is delivery, we are matching a rider now.",
  },
  ASSIGNED: {
    label: "Rider assigned",
    tone: "border-leaf/35 bg-leaf/10 text-forest",
    blurb:
      "A Nosh rider is picking up your food. Your delivery code stays on this page; give it to the rider when the food arrives.",
  },
  PICKED_UP: {
    label: "Rider on the way",
    tone: "border-forest/30 bg-forest text-paper",
    blurb:
      "Your food is on the move. Give the rider the 4-digit delivery code when they reach you.",
  },
  DELIVERED: {
    label: "Delivered",
    tone: "border-ink/15 bg-ink/5 text-ink/60",
    blurb: "Enjoy. This order is closed, and the kitchen would love a rating.",
  },
  COLLECTED: {
    label: "Collected",
    tone: "border-ink/15 bg-ink/5 text-ink/60",
    blurb: "Enjoy. This order is closed.",
  },
  EXPIRED: {
    label: "Not collected",
    tone: "border-ink/20 bg-ink/5 text-ink/60",
    blurb:
      "This order was ready but not collected in time, so it has closed. It is not refunded because the food was prepared.",
  },
  REJECTED: {
    label: "Rejected · refund started",
    tone: "border-clay/35 bg-clay/10 text-clay",
    blurb: "The kitchen could not take this order. Your refund has been started.",
  },
  REFUNDED: {
    label: "Refunded",
    tone: "border-clay/30 bg-clay/5 text-clay",
    blurb: "This order was refunded. Check the refund line below.",
  },
  PAYMENT_FAILED: {
    label: "Payment failed",
    tone: "border-clay/35 bg-clay/10 text-clay",
    blurb: "Novac did not confirm this payment. Nothing was sent to the kitchen.",
  },
  ABANDONED: {
    label: "Payment abandoned",
    tone: "border-ink/20 bg-ink/5 text-ink/60",
    blurb: "Checkout was not completed. Nothing was sent to the kitchen.",
  },
};

const TICKET_STATUS_COPY: Record<
  string,
  { label: string; tone: string; blurb: string }
> = {
  PAID: {
    label: "Ticket issued",
    tone: "border-leaf/35 bg-leaf/10 text-forest",
    blurb: "Payment verified with Novac. Show your ticket code when you board.",
  },
  ACCEPTED: {
    label: "Ticket valid",
    tone: "border-leaf/35 bg-leaf/10 text-forest",
    blurb:
      "Show your ticket code once when you board. It is valid until 11:58 PM today, and an unused ticket is refunded automatically.",
  },
  COLLECTED: {
    label: "Boarded",
    tone: "border-ink/15 bg-ink/5 text-ink/60",
    blurb: "This ticket has been used. Have a good trip.",
  },
  EXPIRED: {
    label: "Expired",
    tone: "border-ink/20 bg-ink/5 text-ink/60",
    blurb: "This ticket was not used in time.",
  },
  REJECTED: {
    label: "Cancelled · refund started",
    tone: "border-clay/35 bg-clay/10 text-clay",
    blurb: "This ticket was not used by the end of the day. Your refund has been started.",
  },
  REFUNDED: {
    label: "Refunded",
    tone: "border-clay/30 bg-clay/5 text-clay",
    blurb: "This ticket was refunded. Check the refund line below.",
  },
};

export function OrderTracker({
  initialOrder,
  initialTimeline,
  supportWhatsApp,
  paymentUrl,
  studentSignedIn,
}: {
  initialOrder: OrderView;
  initialTimeline: TimelineEntry[];
  supportWhatsApp?: string | null;
  paymentUrl?: string | null;
  studentSignedIn?: boolean;
}) {
  const [order, setOrder] = useState(initialOrder);
  const [timeline, setTimeline] = useState(initialTimeline);

  useEffect(() => {
    rememberOrder({
      reference: initialOrder.reference,
      vendorName: initialOrder.vendor.name,
      totalKobo: initialOrder.totalKobo,
      at: initialOrder.createdAt,
    });
  }, [
    initialOrder.reference,
    initialOrder.vendor.name,
    initialOrder.totalKobo,
    initialOrder.createdAt,
  ]);
  const [lastChecked, setLastChecked] = useState<Date>(new Date());
  const [refreshing, setRefreshing] = useState(false);
  const [appOrigin, setAppOrigin] = useState("");
  const [ratingStars, setRatingStars] = useState(0);
  const [ratingComment, setRatingComment] = useState("");
  const [ratingError, setRatingError] = useState<string | null>(null);
  const [ratingSubmitting, setRatingSubmitting] = useState(false);
  const [choiceSubmitting, setChoiceSubmitting] = useState(false);
  const [choiceError, setChoiceError] = useState<string | null>(null);
  const [clock, setClock] = useState(() => Date.now());
  const inFlight = useRef(false);

  useEffect(() => {
    if (order.status !== "READY") return;
    const timer = window.setInterval(() => setClock(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, [order.status]);

  useEffect(() => {
    setAppOrigin(window.location.origin);
  }, []);

  const refresh = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setRefreshing(true);
    try {
      const response = await fetch(
        `/api/orders/${encodeURIComponent(initialOrder.reference)}`,
        { cache: "no-store" }
      );
      if (!response.ok) return;
      const data = (await response.json()) as {
        order: OrderView;
        timeline: TimelineEntry[];
      };
      setOrder(data.order);
      setTimeline(data.timeline);
      setLastChecked(new Date());
    } catch {
      // Keep the last known state; the next poll will try again.
    } finally {
      inFlight.current = false;
      setRefreshing(false);
    }
  }, [initialOrder.reference]);

  useEffect(() => {
    if (FINAL.has(order.status)) return;
    const timer = window.setInterval(() => {
      void refresh();
    }, 4000);
    return () => window.clearInterval(timer);
  }, [order.status, refresh]);

  const ticket = order.vendor.kind === "TRANSPORT";
  const status = (ticket ? TICKET_STATUS_COPY[order.status] : undefined) ??
    STATUS_COPY[order.status] ?? {
    label: order.status,
    tone: "border-ink/15 bg-ink/5 text-ink/60",
    blurb: "",
  };
  const paid = Boolean(order.paidAt);
  const delivery = order.fulfilment === "DELIVERY";
  const updateMessage = buildOrderUpdateMessage(
    {
      reference: order.reference,
      status: order.status,
      vendorName: order.vendor.name,
      customerName: order.customer.name,
      pickupCode: order.pickupCode,
      pickupSlot: order.pickupSlot,
      totalKobo: order.totalKobo,
      fulfilment: order.fulfilment,
      deliveryZoneName: order.deliveryZoneName,
      deliveryCode: order.deliveryCode,
      riderName: order.rider?.name ?? null,
      items: order.items,
    },
    appOrigin
  );

  async function chooseDelivery(
    choice: "PICKUP" | "WAIT"
  ): Promise<void> {
    if (choiceSubmitting) return;
    setChoiceSubmitting(true);
    setChoiceError(null);
    try {
      const response = await fetch(
        `/api/orders/${encodeURIComponent(order.reference)}/delivery-choice`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ choice }),
        }
      );
      const data = (await response.json().catch(() => ({}))) as {
        error?: string;
      };
      if (!response.ok) {
        setChoiceError(data.error ?? "Could not update this order. Try again.");
        return;
      }
      await refresh();
    } catch {
      setChoiceError("Network error. Try again.");
    } finally {
      setChoiceSubmitting(false);
    }
  }

  return (
    <div className="grid gap-8 lg:grid-cols-[1.35fr_1fr] lg:items-start">
      <div className="space-y-6">
        <div className="card p-6 sm:p-8">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="eyebrow">Order {order.reference}</p>
              <h1 className="mt-2 text-3xl text-forest sm:text-4xl">
                {order.vendor.name}
              </h1>
              <p className="mt-1 text-sm text-ink/50">
                {order.vendor.location} ·{" "}
                {delivery
                  ? `Delivery to ${order.deliveryZoneName ?? "your zone"}`
                  : pickupLabel(order.pickupSlot, order.vendor.prepMinutes)}
              </p>
            </div>
            <span className={`pill ${status.tone}`}>{status.label}</span>
          </div>

          <p className="mt-5 max-w-xl text-sm leading-6 text-ink/60">
            {delivery && order.status === "READY"
              ? "The kitchen has finished your order and it is packed. We are matching a rider. If nobody takes it within 15 minutes, you can switch to pickup and get the delivery fee back."
              : status.blurb}
          </p>

          {delivery && order.rider ? (
            <div className="mt-5 rounded-2xl border border-leaf/30 bg-leaf/10 p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-forest/60">
                    Your rider
                  </p>
                  <p className="mt-1 text-sm font-semibold text-forest">
                    {order.rider.name}
                  </p>
                  <p className="mt-0.5 text-xs text-ink/55">
                    {order.status === "ASSIGNED"
                      ? "Picking up your food from the kitchen."
                      : order.status === "PICKED_UP"
                        ? "On the way to you."
                        : order.deliveredAt
                          ? "This delivery is complete."
                          : "Assigned to your order."}
                  </p>
                </div>
                {order.rider.phone ? (
                  <a
                    href={`tel:${order.rider.phone}`}
                    className="btn-ghost btn-small no-underline"
                  >
                    Call rider
                  </a>
                ) : null}
              </div>
            </div>
          ) : null}

          {delivery && order.status === "READY" ? (
            <div className="mt-4 rounded-2xl border border-gold/35 bg-gold/10 p-4">
              <p className="text-sm font-semibold text-[#7c5c1d]">
                {order.deliveryOffer.available
                  ? "No rider yet. Choose what to do."
                  : order.deliveryKeepWaitingUntil &&
                      new Date(order.deliveryKeepWaitingUntil).getTime() > clock
                    ? "You chose to keep waiting. We will check again shortly."
                    : "Matching a rider"}
              </p>
              {order.deliveryOffer.available ? (
                <>
                  <p className="mt-1 text-xs leading-5 text-ink/60">
                    Your food is packed and ready. Switch to pickup and we
                    refund only the delivery fee, or give riders another 15
                    minutes.
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      className="btn-primary btn-small"
                      disabled={choiceSubmitting}
                      onClick={() => void chooseDelivery("PICKUP")}
                    >
                      Switch to pickup, refund {formatNaira(order.deliveryFeeKobo)}
                    </button>
                    <button
                      type="button"
                      className="btn-ghost btn-small"
                      disabled={choiceSubmitting}
                      onClick={() => void chooseDelivery("WAIT")}
                    >
                      Keep waiting 15 minutes
                    </button>
                  </div>
                </>
              ) : (
                <p className="mt-1 text-xs leading-5 text-ink/60">
                  You will get a choice if no rider takes it within 15 minutes
                  of the food being ready.
                </p>
              )}
              {choiceError ? (
                <p className="mt-2 text-xs text-clay">{choiceError}</p>
              ) : null}
            </div>
          ) : null}

          {!studentSignedIn && paid ? (
            <div className="mt-5 rounded-2xl border border-forest/20 bg-forest/5 p-4">
              <p className="text-sm font-semibold text-forest">
                Save your orders and pay faster next time
              </p>
              <p className="mt-1 text-xs leading-5 text-ink/60">
                Create a free account with this phone number. Guest orders on
                this phone join your history, and your details prefill checkout.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Link
                  href={`/me/login?mode=register&next=${encodeURIComponent(
                    `/o/${order.reference}`
                  )}`}
                  className="btn-primary btn-small no-underline"
                >
                  Create account
                </Link>
                <Link
                  href={`/me/login?next=${encodeURIComponent(
                    `/o/${order.reference}`
                  )}`}
                  className="btn-ghost btn-small no-underline"
                >
                  Sign in
                </Link>
              </div>
            </div>
          ) : null}

          {order.status === "AWAITING_PAYMENT" && paymentUrl ? (
            <a
              href={paymentUrl}
              className="btn-primary mt-4 inline-flex no-underline"
            >
              Continue to payment
            </a>
          ) : null}

          {order.fulfilment === "PICKUP" && order.status === "READY" && order.readyAt
            ? (() => {
                const window_ = collectionWindow(order.readyAt, clock);
                const warmMinutes = Math.ceil(window_.warmRemainingMs / 60_000);
                const leftMinutes = Math.max(
                  1,
                  Math.ceil(window_.expiresInMs / 60_000)
                );
                const warm = window_.warmRemainingMs > 0;
                return (
                  <p
                    className={`mt-4 rounded-xl border px-4 py-3 text-sm leading-6 ${
                      warm
                        ? "border-leaf/30 bg-leaf/10 text-forest"
                        : "border-gold/40 bg-gold/10 text-[#7c5c1d]"
                    }`}
                  >
                    {warm
                      ? `Fresh and warm for about ${warmMinutes} more minute${warmMinutes === 1 ? "" : "s"}.`
                      : "It has been ready a while and is cooling."}{" "}
                    Collect within {leftMinutes} minute
                    {leftMinutes === 1 ? "" : "s"} (by{" "}
                    {formatTimeLagos(
                      new Date(clock + window_.expiresInMs)
                    )}
                    ) or the order closes without a refund.
                  </p>
                );
              })()
            : null}

          <div className="mt-7 grid gap-4 sm:grid-cols-[1fr_auto] sm:items-center">
            <div className="rounded-2xl border border-dashed border-ink/20 bg-paper/60 px-5 py-4">
              <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-ink/45">
                {delivery ? "Delivery code" : ticket ? "Ticket code" : "Pickup code"}
              </p>
              {paid ? (
                <p className="mt-1 font-mono text-4xl font-bold tracking-[0.24em] text-clay">
                  {delivery ? order.deliveryCode ?? "----" : order.pickupCode}
                </p>
              ) : (
                <p className="mt-2 text-sm text-ink/40">
                  Released after Novac Verify confirms payment.
                </p>
              )}
              <p className="mt-1 text-[11px] leading-4 text-ink/40">
                {delivery
                  ? "Give this 4-digit code to the rider when your food arrives. The rider checks a separate code with the kitchen when collecting it, so this is the only code you share."
                  : ticket
                    ? "Show this when you board. It works once."
                    : "Show this at the counter. It works once."}
              </p>
            </div>
            <div className="text-xs leading-5 text-ink/45 sm:text-right">
              <p>Placed {formatDateTimeLagos(order.createdAt)}</p>
              {order.readyAt ? (
                <p className="font-semibold text-forest">
                  Ready at {formatTimeLagos(order.readyAt)}
                </p>
              ) : order.acceptedAt ? (
                <p>
                  Accepted at {formatTimeLagos(order.acceptedAt)} · ~
                  {order.vendor.prepMinutes} min
                </p>
              ) : null}
              <p className="mt-1 flex items-center gap-1.5 sm:justify-end">
                <span
                  className={
                    refreshing
                      ? "h-1.5 w-1.5 rounded-full bg-gold"
                      : "h-1.5 w-1.5 rounded-full bg-leaf"
                  }
                />
                {FINAL.has(order.status)
                  ? "Final state"
                  : `Live · checked ${formatTimeLagos(lastChecked)}`}
              </p>
            </div>
          </div>
        </div>

        <div className="card p-6 sm:p-8">
          <h2 className="text-xl text-forest">Timeline</h2>
          <ol className="mt-5">
            {timeline.map((entry, index) => {
              const isLast = index === timeline.length - 1;
              const dot =
                entry.state === "done"
                  ? "border-forest bg-forest text-paper"
                  : entry.state === "failed"
                    ? "border-clay bg-clay text-white"
                    : entry.state === "active"
                      ? "border-gold bg-gold/20 text-[#7c5c1d]"
                      : "border-ink/20 bg-paper text-ink/30";
              return (
                <li key={entry.key} className="relative flex gap-4 pb-6 last:pb-0">
                  {!isLast ? (
                    <span
                      className="absolute left-[13px] top-7 h-full w-px bg-ink/10"
                      aria-hidden="true"
                    />
                  ) : null}
                  <span
                    className={`relative z-10 mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-[11px] font-bold ${dot}`}
                  >
                    {entry.state === "done" ? "✓" : entry.state === "failed" ? "×" : ""}
                  </span>
                  <div className="min-w-0">
                    <p
                      className={
                        entry.state === "pending"
                          ? "text-sm text-ink/40"
                          : "text-sm font-medium text-ink/80"
                      }
                    >
                      {entry.label}
                    </p>
                    <p className="mt-0.5 text-xs text-ink/40">
                      {entry.at
                        ? formatDateTimeLagos(entry.at)
                        : entry.state === "active"
                          ? "In progress"
                          : "Waiting"}
                      {entry.note ? ` · ${entry.note}` : ""}
                    </p>
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
      </div>

      <aside className="space-y-6">
        <div className="ticket p-6">
          <h2 className="text-lg text-forest">Your order</h2>
          <ul className="mt-4 space-y-2 border-b border-dashed border-ink/15 pb-4 text-sm">
            {order.items.map((item, index) => (
              <li
                key={`${item.menuItemId}-${item.name}-${index}`}
                className="flex justify-between gap-3"
              >
                <span className="text-ink/75">
                  {item.name}
                  <span className="ml-1.5 font-mono text-xs text-ink/45">
                    ×{item.quantity}
                  </span>
                  {item.modifiers.length > 0 ? (
                    <span className="block text-xs text-ink/45">
                      +{" "}
                      {item.modifiers
                        .map((mod) =>
                          mod.priceKobo > 0
                            ? `${mod.name} (+${formatNaira(mod.priceKobo)})`
                            : mod.name
                        )
                        .join(", ")}
                    </span>
                  ) : null}
                </span>
                <span className="font-mono text-xs text-ink/60">
                  {formatNaira(item.priceKobo * item.quantity)}
                </span>
              </li>
            ))}
          </ul>
          <dl className="mt-4 space-y-2 text-sm">
            <div className="flex justify-between text-ink/60">
              <dt>Subtotal</dt>
              <dd className="font-mono text-xs">{formatNaira(order.subtotalKobo)}</dd>
            </div>
            <div className="flex justify-between text-ink/60">
              <dt>Platform fee</dt>
              <dd className="font-mono text-xs">
                {formatNaira(order.platformFeeKobo)}
              </dd>
            </div>
            {order.deliveryFeeKobo > 0 ? (
              <div className="flex justify-between text-ink/60">
                <dt>
                  Delivery fee
                  {order.deliveryFeeRefundedKobo > 0 ? " (refunded)" : ""}
                </dt>
                <dd className="font-mono text-xs">
                  {formatNaira(order.deliveryFeeKobo)}
                </dd>
              </div>
            ) : null}
            <div className="flex justify-between font-semibold text-forest">
              <dt>Paid</dt>
              <dd className="font-mono text-sm">{formatNaira(order.totalKobo)}</dd>
            </div>
          </dl>
          {!delivery && order.collectorName ? (
            <p className="mt-4 rounded-lg border-l-4 border-leaf/50 bg-leaf/10 px-3 py-2 text-xs leading-5 text-ink/65">
              <span className="font-semibold text-ink/80">Collected by:</span>{" "}
              {order.collectorName}. Share the pickup code with them.
            </p>
          ) : null}
          {delivery ? (
            <p className="mt-4 rounded-lg border-l-4 border-leaf/50 bg-leaf/10 px-3 py-2 text-xs leading-5 text-ink/65">
              <span className="font-semibold text-ink/80">Deliver to:</span>{" "}
              {[order.deliveryZoneName, order.deliveryLandmark]
                .filter(Boolean)
                .join(" · ")}
            </p>
          ) : null}
          {order.specialInstructions ? (
            <p className="mt-4 rounded-lg border-l-4 border-gold/60 bg-gold/10 px-3 py-2 text-xs leading-5 text-ink/65">
              <span className="font-semibold text-ink/80">Your note to the kitchen:</span>{" "}
              “{order.specialInstructions}”
            </p>
          ) : null}
          <p className="mt-4 text-[11px] leading-5 text-ink/40">
            {order.customer.name} · {order.customer.phone}
          </p>
        </div>

        {order.status === "COLLECTED" || order.status === "DELIVERED" ? (
          <div className="card p-5">
            <p className="eyebrow">How was it?</p>
            {order.rating ? (
              <div className="mt-2">
                <p className="text-lg text-gold" aria-label={`${order.rating.stars} out of 5 stars`}>
                  {"★".repeat(order.rating.stars)}
                  <span className="text-ink/20">{"★".repeat(5 - order.rating.stars)}</span>
                </p>
                {order.rating.comment ? (
                  <p className="mt-2 text-sm leading-6 text-ink/65">“{order.rating.comment}”</p>
                ) : null}
                <p className="mt-1 text-[11px] text-ink/40">Thanks, this helps other students pick well.</p>
              </div>
            ) : (
              <form
                className="mt-3 space-y-3"
                onSubmit={async (event) => {
                  event.preventDefault();
                  if (ratingStars === 0 || ratingSubmitting) return;
                  setRatingSubmitting(true);
                  setRatingError(null);
                  try {
                    const response = await fetch(
                      `/api/orders/${encodeURIComponent(order.reference)}/rating`,
                      {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
                          stars: ratingStars,
                          comment: ratingComment.trim() || undefined,
                        }),
                      }
                    );
                    const data = (await response.json().catch(() => ({}))) as {
                      error?: string;
                    };
                    if (!response.ok) {
                      setRatingError(data.error ?? "Could not save your rating.");
                      return;
                    }
                    await refresh();
                  } catch {
                    setRatingError("Network error. Try again.");
                  } finally {
                    setRatingSubmitting(false);
                  }
                }}
              >
                <div className="flex items-center gap-1" role="radiogroup" aria-label="Star rating">
                  {[1, 2, 3, 4, 5].map((stars) => (
                    <button
                      key={stars}
                      type="button"
                      role="radio"
                      aria-checked={ratingStars === stars}
                      aria-label={`${stars} star${stars === 1 ? "" : "s"}`}
                      onClick={() => setRatingStars(stars)}
                      className={`text-3xl leading-none transition ${
                        stars <= ratingStars ? "text-gold" : "text-ink/20 hover:text-gold/70"
                      }`}
                    >
                      ★
                    </button>
                  ))}
                </div>
                <textarea
                  className="field min-h-[64px] resize-y"
                  value={ratingComment}
                  onChange={(event) => setRatingComment(event.target.value.slice(0, 280))}
                  placeholder="Anything the kitchen should know? (optional)"
                  maxLength={280}
                  aria-label="Rating comment (optional)"
                />
                {ratingError ? (
                  <p className="text-xs text-clay">{ratingError}</p>
                ) : null}
                <button
                  type="submit"
                  className="btn-primary btn-small"
                  disabled={ratingSubmitting || ratingStars === 0}
                >
                  {ratingSubmitting ? "Saving…" : "Send rating"}
                </button>
              </form>
            )}
          </div>
        ) : null}

        {paid ? (
          <div className="card p-5">
            <p className="eyebrow">Updates without this page</p>
            <p className="mt-2 text-xs leading-5 text-ink/55">
              Open a prefilled WhatsApp or SMS message to your own number, or
              keep this page open. Email updates are sent to{" "}
              <span className="font-medium text-ink/75">{order.customer.email}</span>{" "}
              for paid, accepted, ready and refund events when the mail provider
              is configured.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <a
                className="btn-primary btn-small no-underline"
                href={buildWhatsAppLink(order.customer.phone, updateMessage)}
                target="_blank"
                rel="noreferrer"
              >
                WhatsApp
              </a>
              <a
                className="btn-ghost btn-small no-underline"
                href={buildSmsLink(order.customer.phone, updateMessage)}
              >
                SMS
              </a>
            </div>
          </div>
        ) : null}

        {order.payment ? (
          <div className="card p-5 text-xs leading-5 text-ink/55">
            <p className="eyebrow">Payment record</p>
            <dl className="mt-3 space-y-1.5">
              <div className="flex justify-between gap-3">
                <dt>Novac status</dt>
                <dd className="font-mono">{order.payment.status}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt>Reference</dt>
                <dd className="truncate font-mono">{order.payment.reference}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt>Channel</dt>
                <dd>{order.payment.channel ?? "-"}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt>Verified</dt>
                <dd>
                  {order.payment.verifiedAt
                    ? formatDateTimeLagos(order.payment.verifiedAt)
                    : "Not yet"}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt>Novac fee</dt>
                <dd className="font-mono">{formatNaira(order.payment.novacFee)}</dd>
              </div>
            </dl>
            {order.payment.lastVerifyError ? (
              <p className="mt-3 rounded-lg bg-clay/5 p-2 text-[11px] text-clay">
                Last Verify: {order.payment.lastVerifyError}
              </p>
            ) : null}
            {order.refunds.length > 0 ? (
              <div className="mt-4 border-t border-ink/10 pt-3">
                <p className="font-semibold uppercase tracking-[0.1em] text-ink/45">
                  Refund
                </p>
                {order.refunds.map((refund) => (
                  <p key={refund.reference} className="mt-1">
                    {refund.status === "SIMULATED"
                      ? "Simulated in test mode"
                      : refund.status.toLowerCase()}{" "}
                    · {formatNaira(refund.amountKobo)}
                  </p>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}

        <div className="flex flex-wrap gap-3">
          <Link href={`/v/${order.vendor.slug}`} className="btn-ghost no-underline">
            Back to {order.vendor.name}
          </Link>
          <button type="button" onClick={() => void refresh()} className="btn-ghost">
            Check now
          </button>
          {supportWhatsApp ? (
            <a
              className="btn-ghost no-underline"
              target="_blank"
              rel="noreferrer"
              href={`https://wa.me/${supportWhatsApp}?text=${encodeURIComponent(
                `Hi Nosh support, I need help with order ${order.reference} from ${order.vendor.name} (status: ${order.status.toLowerCase().replace(/_/g, " ")}).`
              )}`}
            >
              Problem with this order?
            </a>
          ) : null}
        </div>
      </aside>
    </div>
  );
}
