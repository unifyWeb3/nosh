/**
 * Acceptance policy shared by the server (auto-reject) and the vendor console.
 * Keep this file free of server-only imports so the client can use the same
 * thresholds the backend enforces.
 */

export const AUTO_REJECT_AFTER_MS = 10 * 60 * 1000;
export const URGENCY_WARN_MS = 5 * 60 * 1000;
export const URGENCY_CRITICAL_MS = 2 * 60 * 1000;

export type UrgencyLevel = "calm" | "warn" | "critical" | "expired";

export interface AcceptanceUrgency {
  /** Milliseconds until Nosh auto-refunds the order. Never negative. */
  remainingMs: number;
  level: UrgencyLevel;
  /** True once the deadline has passed; the next poll will refund. */
  expired: boolean;
}

export function acceptanceUrgency(
  paidAt: string | Date,
  now: number | Date = Date.now()
): AcceptanceUrgency {
  const paid = typeof paidAt === "string" ? new Date(paidAt) : paidAt;
  const nowMs = typeof now === "number" ? now : now.getTime();
  const raw = paid.getTime() + AUTO_REJECT_AFTER_MS - nowMs;
  const remainingMs = Math.max(0, raw);
  if (raw <= 0) return { remainingMs: 0, level: "expired", expired: true };
  if (remainingMs <= URGENCY_CRITICAL_MS) {
    return { remainingMs, level: "critical", expired: false };
  }
  if (remainingMs <= URGENCY_WARN_MS) {
    return { remainingMs, level: "warn", expired: false };
  }
  return { remainingMs, level: "calm", expired: false };
}

/** `m:ss` for a countdown, rounded up so it only shows 0:00 at expiry. */
export function formatCountdown(remainingMs: number): string {
  if (remainingMs <= 0) return "0:00";
  const totalSeconds = Math.ceil(remainingMs / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}
