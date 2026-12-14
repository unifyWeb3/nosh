import type { OrderStatus } from "@prisma/client";

/**
 * Order status machine. Payment success is the only path into PAID, and that
 * only happens after Verify matches reference, amount and currency.
 */
export const ORDER_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  AWAITING_PAYMENT: ["PAID", "PAYMENT_FAILED", "ABANDONED"],
  PAID: ["ACCEPTED", "REJECTED", "REFUNDED"],
  ACCEPTED: ["READY", "REJECTED", "REFUNDED"],
  READY: ["ASSIGNED", "COLLECTED", "EXPIRED", "REFUNDED"],
  ASSIGNED: ["PICKED_UP", "REJECTED", "REFUNDED"],
  PICKED_UP: ["DELIVERED"],
  DELIVERED: [],
  COLLECTED: [],
  EXPIRED: [],
  REJECTED: ["REFUNDED"],
  REFUNDED: [],
  PAYMENT_FAILED: ["PAID"],
  ABANDONED: ["PAID"],
};

export const FINAL_ORDER_STATUSES: OrderStatus[] = [
  "DELIVERED",
  "COLLECTED",
  "EXPIRED",
  "REFUNDED",
  "PAYMENT_FAILED",
  "ABANDONED",
];

export const OPEN_ORDER_STATUSES: OrderStatus[] = [
  "AWAITING_PAYMENT",
  "PAID",
  "ACCEPTED",
  "READY",
  "ASSIGNED",
  "PICKED_UP",
];

export function canTransitionOrder(
  from: OrderStatus,
  to: OrderStatus
): boolean {
  if (from === to) return false;
  return ORDER_TRANSITIONS[from]?.includes(to) ?? false;
}

export function isFinalOrderStatus(status: OrderStatus): boolean {
  return FINAL_ORDER_STATUSES.includes(status);
}

/** The order status implied by a verified payment status, or null for no move. */
export function orderStatusForPayment(
  paymentStatus: string,
  currentOrderStatus: OrderStatus
): OrderStatus | null {
  switch (paymentStatus) {
    case "SUCCESSFUL":
      if (
        currentOrderStatus === "AWAITING_PAYMENT" ||
        currentOrderStatus === "PAYMENT_FAILED" ||
        currentOrderStatus === "ABANDONED"
      ) {
        return "PAID";
      }
      return null;
    case "FAILED":
      return currentOrderStatus === "AWAITING_PAYMENT"
        ? "PAYMENT_FAILED"
        : null;
    case "ABANDONED":
      return currentOrderStatus === "AWAITING_PAYMENT" ? "ABANDONED" : null;
    case "REFUNDED":
    case "REVERSED":
      return [
        "PAID",
        "ACCEPTED",
        "READY",
        "ASSIGNED",
        "REJECTED",
        "COLLECTED",
      ].includes(currentOrderStatus)
        ? "REFUNDED"
        : null;
    default:
      return null;
  }
}

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  AWAITING_PAYMENT: "Awaiting payment",
  PAID: "Paid",
  ACCEPTED: "Accepted",
  READY: "Ready",
  ASSIGNED: "Rider assigned",
  PICKED_UP: "Rider on the way",
  DELIVERED: "Delivered",
  COLLECTED: "Collected",
  EXPIRED: "Not collected",
  REJECTED: "Rejected",
  REFUNDED: "Refunded",
  PAYMENT_FAILED: "Payment failed",
  ABANDONED: "Payment abandoned",
};
