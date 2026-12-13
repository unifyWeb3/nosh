/** Pure calculations behind the vendor dashboard insights. */

export interface AcceptedOrderTiming {
  paidAt: Date | null;
  acceptedAt: Date | null;
}

/**
 * Average seconds from payment to acceptance for the given orders. Orders
 * without both timestamps, or with a clock skew that makes acceptance look
 * earlier than payment, are ignored.
 */
export function averageAcceptSeconds(
  rows: AcceptedOrderTiming[]
): number | null {
  const durations = rows
    .filter(
      (row): row is { paidAt: Date; acceptedAt: Date } =>
        row.paidAt instanceof Date && row.acceptedAt instanceof Date
    )
    .map((row) => row.acceptedAt.getTime() - row.paidAt.getTime())
    .filter((ms) => ms >= 0);

  if (durations.length === 0) return null;
  return Math.round(
    durations.reduce((total, ms) => total + ms, 0) / durations.length / 1000
  );
}

/** Rounded percentage change; null when there is no meaningful baseline. */
export function percentChange(
  current: number,
  previous: number
): number | null {
  if (previous <= 0) return current > 0 ? 100 : null;
  return Math.round(((current - previous) / previous) * 100);
}

/** Compact duration for stat cards: `42s`, `3m 12s`, `11m`. */
export function formatAcceptDuration(seconds: number | null): string {
  if (seconds === null) return "—";
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return rest === 0 ? `${minutes}m` : `${minutes}m ${rest}s`;
}
