import type {
  Order,
  OrderStatus,
  Payment,
  PaymentEvent,
  PaymentStatus,
  Prisma,
  Refund,
  RefundStatus,
  Vendor,
} from "@prisma/client";
import { deliveryPickupOffer } from "@/lib/order-policy";

export interface OrderItemView {
  menuItemId: string;
  name: string;
  priceKobo: number;
  quantity: number;
  modifiers: Array<{ modifierId: string; name: string; priceKobo: number }>;
}

export interface PublicOrderView {
  id: string;
  reference: string;
  status: OrderStatus;
  vendor: {
    id: string;
    slug: string;
    name: string;
    kind: "KITCHEN" | "TRANSPORT";
    location: string;
    prepMinutes: number;
  };
  items: OrderItemView[];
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
    status: PaymentStatus;
    channel: string | null;
    redirectUrl: string | null;
    novacFee: number;
    verifiedAt: string | null;
    lastVerifyAt: string | null;
    lastVerifyError: string | null;
    events: Array<{
      fromStatus: PaymentStatus | null;
      toStatus: PaymentStatus;
      source: string;
      createdAt: string;
    }>;
  } | null;
  refunds: Array<{
    reference: string;
    status: RefundStatus;
    amountKobo: number;
    createdAt: string;
  }>;
}

type OrderWithRelations = Order & {
  vendor: Pick<Vendor, "id" | "slug" | "name" | "kind" | "location" | "prepMinutes">;
  payment:
    | (Payment & { events: PaymentEvent[]; refunds: Refund[] })
    | null;
  rating?: { stars: number; comment: string | null; createdAt: Date } | null;
  rider?: { id: string; name: string; phone: string } | null;
};

export function toOrderItems(itemsJson: Prisma.JsonValue): OrderItemView[] {
  if (!Array.isArray(itemsJson)) return [];
  return itemsJson
    .map((entry) => {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) return null;
      const record = entry as Record<string, unknown>;
      const menuItemId =
        typeof record.menuItemId === "string" ? record.menuItemId : "";
      const name = typeof record.name === "string" ? record.name : "Item";
      const priceKobo =
        typeof record.priceKobo === "number" ? record.priceKobo : 0;
      const quantity = typeof record.quantity === "number" ? record.quantity : 1;
      const modifiers = Array.isArray(record.modifiers)
        ? record.modifiers.flatMap((entry) => {
            if (!entry || typeof entry !== "object" || Array.isArray(entry)) return [];
            const mod = entry as Record<string, unknown>;
            const modifierId = typeof mod.modifierId === "string" ? mod.modifierId : "";
            const modName = typeof mod.name === "string" ? mod.name : "";
            const modPrice = typeof mod.priceKobo === "number" ? mod.priceKobo : 0;
            return modifierId && modName
              ? [{ modifierId, name: modName, priceKobo: modPrice }]
              : [];
          })
        : [];
      return menuItemId ? { menuItemId, name, priceKobo, quantity, modifiers } : null;
    })
    .filter((item): item is OrderItemView => item !== null);
}

export function serializeOrder(
  order: OrderWithRelations,
  options: { includeDeliveryCode?: boolean } = {}
): PublicOrderView {
  return {
    id: order.id,
    reference: order.reference,
    status: order.status,
    vendor: {
      id: order.vendor.id,
      slug: order.vendor.slug,
      name: order.vendor.name,
      kind: order.vendor.kind,
      location: order.vendor.location,
      prepMinutes: order.vendor.prepMinutes,
    },
    items: toOrderItems(order.itemsJson),
    specialInstructions: order.specialInstructions ?? null,
    collectorName: order.collectorName ?? null,
    expiredAt: order.expiredAt?.toISOString() ?? null,
    rating: order.rating
      ? {
          stars: order.rating.stars,
          comment: order.rating.comment,
          createdAt: order.rating.createdAt.toISOString(),
        }
      : null,
    customer: {
      name: order.customerName,
      phone: order.customerPhone,
      email: order.customerEmail,
    },
    pickupSlot: order.pickupSlot,
    pickupCode: order.pickupCode,
    fulfilment: order.fulfilment,
    deliveryZoneName: order.deliveryZoneName,
    deliveryFeeKobo: order.deliveryFeeKobo,
    deliveryFeeRefundedKobo: order.deliveryFeeRefundedKobo,
    deliveryLandmark: order.deliveryLandmark,
    deliveryCode:
      options.includeDeliveryCode === false ? null : order.deliveryCode,
    deliveryKeepWaitingUntil:
      order.deliveryKeepWaitingUntil?.toISOString() ?? null,
    deliveryOffer: deliveryPickupOffer(order),
    rider:
      order.fulfilment === "DELIVERY" && order.rider
        ? {
            id: order.rider.id,
            name: order.rider.name,
            phone:
              order.status === "DELIVERED" ? null : order.rider.phone ?? null,
          }
        : null,
    subtotalKobo: order.subtotalKobo,
    platformFeeKobo: order.platformFeeKobo,
    totalKobo: order.totalKobo,
    splitSettled: order.splitSettled,
    createdAt: order.createdAt.toISOString(),
    paidAt: order.paidAt?.toISOString() ?? null,
    acceptedAt: order.acceptedAt?.toISOString() ?? null,
    readyAt: order.readyAt?.toISOString() ?? null,
    assignedAt: order.assignedAt?.toISOString() ?? null,
    pickedUpAt: order.pickedUpAt?.toISOString() ?? null,
    deliveredAt: order.deliveredAt?.toISOString() ?? null,
    deliveryFailedAt: order.deliveryFailedAt?.toISOString() ?? null,
    collectedAt: order.collectedAt?.toISOString() ?? null,
    rejectedAt: order.rejectedAt?.toISOString() ?? null,
    refundedAt: order.refundedAt?.toISOString() ?? null,
    rejectionReason: order.rejectionReason,
    payment: order.payment
      ? {
          reference: order.payment.reference,
          status: order.payment.status,
          channel: order.payment.channel,
          redirectUrl: order.payment.redirectUrl ?? null,
          novacFee: order.payment.novacFee,
          verifiedAt: order.payment.verifiedAt?.toISOString() ?? null,
          lastVerifyAt: order.payment.lastVerifyAt?.toISOString() ?? null,
          lastVerifyError: order.payment.lastVerifyError,
          events: order.payment.events.map((event) => ({
            fromStatus: event.fromStatus,
            toStatus: event.toStatus,
            source: event.source,
            createdAt: event.createdAt.toISOString(),
          })),
        }
      : null,
    refunds: order.payment
      ? order.payment.refunds.map((refund) => ({
          reference: refund.reference,
          status: refund.status,
          amountKobo: refund.amountKobo,
          createdAt: refund.createdAt.toISOString(),
        }))
      : [],
  };
}

export function orderTimeline(order: PublicOrderView): Array<{
  key: string;
  label: string;
  at: string | null;
  state: "done" | "active" | "failed" | "pending";
  note?: string;
}> {
  const ticket = order.vendor.kind === "TRANSPORT";
  const paidSource = order.payment?.events.find(
    (event) => event.toStatus === "SUCCESSFUL"
  )?.source;

  const entries: Array<{
    key: string;
    label: string;
    at: string | null;
    state: "done" | "active" | "failed" | "pending";
    note?: string;
  }> = [
    {
      key: "created",
      label: "Order placed",
      at: order.createdAt,
      state: "done" as const,
    },
    {
      key: "paid",
      label:
        order.payment?.status === "SUCCESSFUL" ||
        order.payment?.status === "REFUNDED" ||
        order.payment?.status === "REVERSED"
          ? "Paid, verified with Novac"
          : "Awaiting payment",
      at: order.paidAt,
      state: order.paidAt ? ("done" as const) : ("active" as const),
      note: paidSource ? sourceLabel(paidSource) : undefined,
    },
    ...(ticket
      ? [
          {
            key: "accepted",
            label: "Ticket issued",
            at: order.acceptedAt,
            state: order.acceptedAt
              ? ("done" as const)
              : order.status === "PAID"
                ? ("active" as const)
                : ("pending" as const),
          },
        ]
      : [
          {
            key: "accepted",
            label: "Accepted by kitchen",
            at: order.acceptedAt,
            state: order.acceptedAt
              ? ("done" as const)
              : order.status === "PAID"
                ? ("active" as const)
                : ("pending" as const),
          },
          {
            key: "ready",
            label:
              order.fulfilment === "DELIVERY"
                ? "Food ready for the rider"
                : "Ready for pickup",
            at: order.readyAt,
            state: order.readyAt
              ? ("done" as const)
              : order.status === "ACCEPTED"
                ? ("active" as const)
                : ("pending" as const),
          },
        ]),
  ];

  if (ticket) {
    entries.push({
      key: "collected",
      label: "Boarded",
      at: order.collectedAt,
      state: order.collectedAt
        ? ("done" as const)
        : order.status === "ACCEPTED"
          ? ("active" as const)
          : ("pending" as const),
    });
  } else if (order.fulfilment === "DELIVERY") {
    entries.push({
      key: "rider-assigned",
      label: order.rider ? `Rider assigned: ${order.rider.name}` : "Waiting for a rider",
      at: order.assignedAt,
      state: order.assignedAt
        ? ("done" as const)
        : order.status === "READY"
          ? ("active" as const)
          : ("pending" as const),
    });
    entries.push({
      key: "picked-up",
      label: "Picked up from the kitchen",
      at: order.pickedUpAt,
      state: order.pickedUpAt
        ? ("done" as const)
        : order.status === "ASSIGNED"
          ? ("active" as const)
          : ("pending" as const),
    });
    entries.push({
      key: "delivered",
      label: "Delivered",
      at: order.deliveredAt,
      state: order.deliveredAt
        ? ("done" as const)
        : order.status === "PICKED_UP"
          ? ("active" as const)
          : ("pending" as const),
    });
  } else {
    entries.push({
      key: "collected",
      label: "Collected",
      at: order.collectedAt,
      state: order.collectedAt
        ? ("done" as const)
        : order.status === "READY"
          ? ("active" as const)
          : ("pending" as const),
    });
  }

  if (order.rejectedAt && !(ticket && order.expiredAt)) {
    entries.push({
      key: "rejected",
      label: ticket ? "Ticket cancelled" : "Rejected by kitchen",
      at: order.rejectedAt,
      state: "failed" as const,
      note: order.rejectionReason ?? undefined,
    });
  }

  if (order.expiredAt) {
    entries.push(
      ticket
        ? {
            key: "expired",
            label: "Ticket expired unused",
            at: order.expiredAt,
            state: "failed" as const,
            note: "Refunded automatically at the end of the day",
          }
        : {
            key: "expired",
            label: "Not collected, order closed",
            at: order.expiredAt,
            state: "failed" as const,
            note: "Not refunded: the food was prepared",
          }
    );
  }

  if (order.deliveryFailedAt) {
    entries.push({
      key: "delivery-failed",
      label: "Delivery could not be completed",
      at: order.deliveryFailedAt,
      state: "failed" as const,
      note: "The order was refunded in full",
    });
  }

  if (order.payment?.status === "FAILED") {
    entries.push({
      key: "payment-failed",
      label: "Payment failed",
      at: order.payment.events.find((event) => event.toStatus === "FAILED")?.createdAt ?? null,
      state: "failed" as const,
    });
  }
  if (order.payment?.status === "ABANDONED") {
    entries.push({
      key: "payment-abandoned",
      label: "Payment abandoned",
      at: order.payment.events.find((event) => event.toStatus === "ABANDONED")?.createdAt ?? null,
      state: "failed" as const,
    });
  }

  if (order.refundedAt) {
    const refund = order.refunds[0];
    entries.push({
      key: "refunded",
      label:
        refund?.status === "SIMULATED"
          ? "Refund (simulated in test mode)"
          : refund?.status === "PENDING"
            ? "Refund processing"
            : "Refunded",
      at: order.refundedAt,
      state: "done" as const,
      note: refund
        ? `${refund.reference} · ${refund.status.toLowerCase()}`
        : undefined,
    });
  } else if (order.refunds[0]) {
    entries.push({
      key: "refund-pending",
      label: "Refund requested",
      at: order.refunds[0].createdAt,
      state: "active" as const,
      note: order.refunds[0].status,
    });
  }

  return entries;
}

function sourceLabel(source: string): string {
  switch (source) {
    case "WEBHOOK":
      return "confirmed by webhook + Verify";
    case "REDIRECT":
      return "confirmed on return from checkout";
    case "POLL":
      return "confirmed by verification poll";
    case "VERIFY":
      return "confirmed by Verify";
    default:
      return "confirmed with Novac";
  }
}
