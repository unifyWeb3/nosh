import type { PaymentStatus } from "@prisma/client";

/**
 * Payment status machine.
 *
 * A late `successful` verdict from Novac may override failed or abandoned
 * (Novac retries and state can arrive out of order). A successful payment is
 * never downgraded by a later failed/abandoned notification.
 */
export const PAYMENT_TRANSITIONS: Record<PaymentStatus, PaymentStatus[]> = {
  INITIATED: ["PENDING", "SUCCESSFUL", "FAILED", "ABANDONED"],
  PENDING: ["SUCCESSFUL", "FAILED", "ABANDONED"],
  SUCCESSFUL: ["REFUNDED", "REVERSED"],
  FAILED: ["SUCCESSFUL"],
  ABANDONED: ["SUCCESSFUL"],
  REVERSED: [],
  REFUNDED: [],
};

export const FINAL_PAYMENT_STATUSES: PaymentStatus[] = [
  "SUCCESSFUL",
  "FAILED",
  "ABANDONED",
  "REVERSED",
  "REFUNDED",
];

export function isFinalPaymentStatus(status: PaymentStatus): boolean {
  return FINAL_PAYMENT_STATUSES.includes(status);
}

export function canTransitionPayment(
  from: PaymentStatus,
  to: PaymentStatus
): boolean {
  if (from === to) return false;
  return PAYMENT_TRANSITIONS[from]?.includes(to) ?? false;
}

/**
 * Novac's documented verify values: pending, verification_pending, successful,
 * failed, abandoned, reversed. Extra spellings are mapped defensively.
 */
export function mapNovacPaymentStatus(
  rawStatus: string | null | undefined
): PaymentStatus | null {
  if (!rawStatus) return null;
  const value = rawStatus.trim().toLowerCase().replace(/[\s-]+/g, "_");
  switch (value) {
    case "successful":
    case "success":
    case "completed":
    case "complete":
    case "paid":
    case "approved":
      return "SUCCESSFUL";
    case "pending":
    case "verification_pending":
    case "processing":
    case "initiated":
    case "ongoing":
      return "PENDING";
    case "failed":
    case "failure":
    case "declined":
    case "error":
      return "FAILED";
    case "abandoned":
    case "cancelled":
    case "canceled":
    case "expired":
      return "ABANDONED";
    case "reversed":
    case "reversal":
      return "REVERSED";
    case "refunded":
    case "refund":
      return "REFUNDED";
    default:
      return null;
  }
}

export const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  INITIATED: "Checkout opened",
  PENDING: "Awaiting payment",
  SUCCESSFUL: "Paid",
  FAILED: "Payment failed",
  ABANDONED: "Payment abandoned",
  REVERSED: "Payment reversed",
  REFUNDED: "Refunded",
};
