/**
 * Acceptance policy shared by the server (auto-reject) and the vendor console.
 * Keep this file free of server-only imports so the client can use the same
 * thresholds the backend enforces.
 */

import { startOfDayLagos } from "@/lib/time";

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

/**
 * Delivery waits for a rider after READY. Once this passes the student can
 * switch to pickup with the delivery fee refunded, or snooze for another
 * window.
 */
export const DELIVERY_OFFER_AFTER_MS = 15 * 60 * 1000;
export const DELIVERY_KEEP_WAITING_MS = 15 * 60 * 1000;

export interface DeliveryPickupOffer {
  available: boolean;
  minutesWaiting: number | null;
  waitUntil: string | null;
}

export function deliveryPickupOffer(
  order: {
    fulfilment: string;
    status: string;
    riderId: string | null;
    readyAt: Date | string | null;
    deliveryKeepWaitingUntil: Date | string | null;
  },
  now: Date = new Date()
): DeliveryPickupOffer {
  const readyAt = order.readyAt
    ? typeof order.readyAt === "string"
      ? new Date(order.readyAt)
      : order.readyAt
    : null;
  const waitUntil = order.deliveryKeepWaitingUntil
    ? typeof order.deliveryKeepWaitingUntil === "string"
      ? new Date(order.deliveryKeepWaitingUntil)
      : order.deliveryKeepWaitingUntil
    : null;
  if (
    order.fulfilment !== "DELIVERY" ||
    order.status !== "READY" ||
    order.riderId ||
    !readyAt
  ) {
    return {
      available: false,
      minutesWaiting: readyAt
        ? Math.max(0, Math.floor((now.getTime() - readyAt.getTime()) / 60_000))
        : null,
      waitUntil: waitUntil?.toISOString() ?? null,
    };
  }
  const waitedMs = now.getTime() - readyAt.getTime();
  const minutesWaiting = Math.max(0, Math.floor(waitedMs / 60_000));
  const snoozed = waitUntil !== null && waitUntil.getTime() > now.getTime();
  return {
    available: waitedMs >= DELIVERY_OFFER_AFTER_MS && !snoozed,
    minutesWaiting,
    waitUntil: waitUntil?.toISOString() ?? null,
  };
}

/** Food is kept warm for about this long after the kitchen marks it ready. */
export const READY_WARM_MS = 30 * 60 * 1000;
/** A ready order nobody collects expires after this long, or at 11:58 PM Lagos. */
export const READY_EXPIRE_AFTER_MS = 3 * 60 * 60 * 1000;
const END_OF_DAY_MINUTES = 23 * 60 + 58;

/**
 * A transport ticket is valid on the Lagos day it was paid for. Unused tickets
 * close and refund at 11:58 PM, the same end-of-day boundary used by pickup.
 */
export function ticketValidUntil(paidAt: string | Date): Date {
  const paid = typeof paidAt === "string" ? new Date(paidAt) : paidAt;
  return new Date(
    startOfDayLagos(paid).getTime() + END_OF_DAY_MINUTES * 60 * 1000
  );
}

/**
 * When an uncollected READY order expires: three hours after ready, or 11:58 PM
 * Lagos time on the day it became ready, whichever is sooner, but never sooner
 * than the 30 minute warm window.
 */
export function readyExpiresAt(readyAt: string | Date): Date {
  const ready = typeof readyAt === "string" ? new Date(readyAt) : readyAt;
  const dayEnd = new Date(
    startOfDayLagos(ready).getTime() + END_OF_DAY_MINUTES * 60 * 1000
  );
  const floor = ready.getTime() + READY_WARM_MS;
  const cap = ready.getTime() + READY_EXPIRE_AFTER_MS;
  return new Date(Math.min(cap, Math.max(dayEnd.getTime(), floor)));
}

export interface CollectionWindow {
  /** Ms until the food stops being warm. Never negative. */
  warmRemainingMs: number;
  /** Ms until the order expires and can no longer be collected. Never negative. */
  expiresInMs: number;
  expired: boolean;
}

export function collectionWindow(
  readyAt: string | Date,
  now: number | Date = Date.now()
): CollectionWindow {
  const ready = typeof readyAt === "string" ? new Date(readyAt) : readyAt;
  const nowMs = typeof now === "number" ? now : now.getTime();
  const expiresInMs = readyExpiresAt(ready).getTime() - nowMs;
  return {
    warmRemainingMs: Math.max(0, ready.getTime() + READY_WARM_MS - nowMs),
    expiresInMs: Math.max(0, expiresInMs),
    expired: expiresInMs <= 0,
  };
}

/** Minutes after midnight in Africa/Lagos (WAT, UTC+1, no DST). */
export function lagosMinutesOfDay(now: Date = new Date()): number {
  const lagos = new Date(now.getTime() + 60 * 60 * 1000);
  return lagos.getUTCHours() * 60 + lagos.getUTCMinutes();
}

/**
 * Whether a kitchen's opening hours allow orders right now. Hours are optional:
 * if either bound is missing the kitchen is always within hours (the manual
 * open/closed switch still applies). Supports hours that cross midnight.
 */
export function isWithinOpeningHours(
  opensAtMinutes: number | null | undefined,
  closesAtMinutes: number | null | undefined,
  now: Date = new Date()
): boolean {
  if (opensAtMinutes == null || closesAtMinutes == null) return true;
  if (opensAtMinutes === closesAtMinutes) return true;
  const minutes = lagosMinutesOfDay(now);
  return opensAtMinutes < closesAtMinutes
    ? minutes >= opensAtMinutes && minutes < closesAtMinutes
    : minutes >= opensAtMinutes || minutes < closesAtMinutes;
}

export function formatMinutesOfDay(minutes: number): string {
  const hour24 = Math.floor(minutes / 60) % 24;
  const minute = minutes % 60;
  const suffix = hour24 >= 12 ? "PM" : "AM";
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return `${hour12}:${String(minute).padStart(2, "0")} ${suffix}`;
}

export function parseTimeInput(value: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
}

export function minutesToTimeInput(minutes: number | null | undefined): string {
  if (minutes == null) return "";
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

export interface KitchenAvailability {
  open: boolean;
  /** Short reason shown to students when closed, or null when open. */
  reason: string | null;
}

export function kitchenAvailability(
  vendor: {
    isOpen: boolean;
    opensAtMinutes: number | null;
    closesAtMinutes: number | null;
  },
  now: Date = new Date()
): KitchenAvailability {
  if (!vendor.isOpen) {
    return { open: false, reason: "The kitchen has paused orders for now." };
  }
  if (!isWithinOpeningHours(vendor.opensAtMinutes, vendor.closesAtMinutes, now)) {
    return {
      open: false,
      reason: `Open daily ${formatMinutesOfDay(vendor.opensAtMinutes!)} to ${formatMinutesOfDay(vendor.closesAtMinutes!)}.`,
    };
  }
  return { open: true, reason: null };
}
