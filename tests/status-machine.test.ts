import { describe, expect, it } from "vitest";
import {
  canTransitionPayment,
  isFinalPaymentStatus,
} from "@/lib/payment-status";
import {
  canTransitionOrder,
  orderStatusForPayment,
} from "@/lib/order-status";

describe("payment status machine", () => {
  it("allows the happy path", () => {
    expect(canTransitionPayment("INITIATED", "PENDING")).toBe(true);
    expect(canTransitionPayment("INITIATED", "SUCCESSFUL")).toBe(true);
    expect(canTransitionPayment("PENDING", "SUCCESSFUL")).toBe(true);
    expect(canTransitionPayment("SUCCESSFUL", "REFUNDED")).toBe(true);
  });

  it("allows a late success after failure or abandonment", () => {
    expect(canTransitionPayment("FAILED", "SUCCESSFUL")).toBe(true);
    expect(canTransitionPayment("ABANDONED", "SUCCESSFUL")).toBe(true);
  });

  it("never downgrades a successful payment", () => {
    expect(canTransitionPayment("SUCCESSFUL", "FAILED")).toBe(false);
    expect(canTransitionPayment("SUCCESSFUL", "ABANDONED")).toBe(false);
    expect(canTransitionPayment("REFUNDED", "SUCCESSFUL")).toBe(false);
  });

  it("does not transition to the same state", () => {
    expect(canTransitionPayment("SUCCESSFUL", "SUCCESSFUL")).toBe(false);
  });

  it("knows final statuses", () => {
    expect(isFinalPaymentStatus("SUCCESSFUL")).toBe(true);
    expect(isFinalPaymentStatus("FAILED")).toBe(true);
    expect(isFinalPaymentStatus("INITIATED")).toBe(false);
  });
});

describe("order status machine", () => {
  it("moves through the pickup lifecycle", () => {
    expect(canTransitionOrder("AWAITING_PAYMENT", "PAID")).toBe(true);
    expect(canTransitionOrder("PAID", "ACCEPTED")).toBe(true);
    expect(canTransitionOrder("ACCEPTED", "READY")).toBe(true);
    expect(canTransitionOrder("READY", "COLLECTED")).toBe(true);
    expect(canTransitionOrder("COLLECTED", "READY")).toBe(false);
  });

  it("supports auto-reject -> refund", () => {
    expect(canTransitionOrder("PAID", "REJECTED")).toBe(true);
    expect(canTransitionOrder("REJECTED", "REFUNDED")).toBe(true);
  });

  it("only lets verified payment success reach PAID", () => {
    expect(orderStatusForPayment("SUCCESSFUL", "AWAITING_PAYMENT")).toBe("PAID");
    expect(orderStatusForPayment("SUCCESSFUL", "PAYMENT_FAILED")).toBe("PAID");
    expect(orderStatusForPayment("FAILED", "AWAITING_PAYMENT")).toBe(
      "PAYMENT_FAILED"
    );
    expect(orderStatusForPayment("SUCCESSFUL", "COLLECTED")).toBeNull();
  });
});
