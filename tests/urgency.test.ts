import { describe, expect, it } from "vitest";
import {
  AUTO_REJECT_AFTER_MS,
  acceptanceUrgency,
  formatCountdown,
} from "@/lib/order-policy";

const paidAt = new Date("2026-12-13T10:00:00.000Z");
const at = (msAfterPaid: number) => paidAt.getTime() + msAfterPaid;

describe("vendor acceptance urgency", () => {
  it("stays calm with more than five minutes left", () => {
    const urgency = acceptanceUrgency(paidAt, at(2 * 60 * 1000));
    expect(urgency.level).toBe("calm");
    expect(urgency.expired).toBe(false);
    expect(urgency.remainingMs).toBe(8 * 60 * 1000);
  });

  it("warns at the five-minute threshold", () => {
    expect(acceptanceUrgency(paidAt, at(5 * 60 * 1000)).level).toBe("warn");
    expect(acceptanceUrgency(paidAt, at(5 * 60 * 1000 + 1)).level).toBe("warn");
  });

  it("escalates to critical at the two-minute threshold", () => {
    expect(acceptanceUrgency(paidAt, at(8 * 60 * 1000)).level).toBe("critical");
    expect(acceptanceUrgency(paidAt, at(9 * 60 * 1000)).level).toBe("critical");
  });

  it("expires exactly at the ten-minute auto-refund deadline", () => {
    const urgency = acceptanceUrgency(paidAt, at(AUTO_REJECT_AFTER_MS));
    expect(urgency.expired).toBe(true);
    expect(urgency.level).toBe("expired");
    expect(urgency.remainingMs).toBe(0);
  });

  it("never counts past the deadline", () => {
    const urgency = acceptanceUrgency(paidAt, at(15 * 60 * 1000));
    expect(urgency.remainingMs).toBe(0);
    expect(urgency.expired).toBe(true);
  });

  it("formats a countdown as m:ss and only shows 0:00 at expiry", () => {
    expect(formatCountdown(10 * 60 * 1000)).toBe("10:00");
    expect(formatCountdown(61_000)).toBe("1:01");
    expect(formatCountdown(1)).toBe("0:01");
    expect(formatCountdown(0)).toBe("0:00");
  });
});
