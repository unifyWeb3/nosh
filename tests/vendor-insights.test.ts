import { describe, expect, it } from "vitest";
import {
  averageAcceptSeconds,
  formatAcceptDuration,
  percentChange,
} from "@/lib/vendor-insights";

describe("vendor insights", () => {
  const paidAt = new Date("2026-12-13T10:00:00.000Z");
  const accepted = (seconds: number) =>
    new Date(paidAt.getTime() + seconds * 1000);

  it("averages payment-to-accept durations", () => {
    expect(
      averageAcceptSeconds([
        { paidAt, acceptedAt: accepted(60) },
        { paidAt, acceptedAt: accepted(180) },
        { paidAt, acceptedAt: accepted(120) },
      ])
    ).toBe(120);
  });

  it("ignores missing timestamps and clock-skewed accepts", () => {
    expect(
      averageAcceptSeconds([
        { paidAt: null, acceptedAt: accepted(30) },
        { paidAt, acceptedAt: null },
        { paidAt, acceptedAt: accepted(-15) },
        { paidAt, acceptedAt: accepted(90) },
      ])
    ).toBe(90);
  });

  it("returns null when nothing has been accepted", () => {
    expect(averageAcceptSeconds([])).toBeNull();
  });

  it("compares today with the same time yesterday", () => {
    expect(percentChange(150_000, 100_000)).toBe(50);
    expect(percentChange(50_000, 100_000)).toBe(-50);
    expect(percentChange(100_000, 0)).toBe(100);
    expect(percentChange(0, 0)).toBeNull();
  });

  it("formats accept duration for stat cards", () => {
    expect(formatAcceptDuration(null)).toBe("—");
    expect(formatAcceptDuration(42)).toBe("42s");
    expect(formatAcceptDuration(192)).toBe("3m 12s");
    expect(formatAcceptDuration(660)).toBe("11m");
  });
});
