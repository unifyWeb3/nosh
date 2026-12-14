import crypto from "node:crypto";
import { getDb } from "@/lib/db";
import { hashPin, verifyPin } from "@/lib/auth";
import { getNovacMode } from "@/lib/env";
import { normalizePhone } from "@/lib/phone";
import {
  clearRateLimit,
  rateLimitStatus,
  recordRateLimitFailure,
} from "@/lib/rate-limit";

export const RIDER_SESSION_TTL_MS = 12 * 60 * 60 * 1000;
export const RIDER_LOGIN_LIMIT = 5;
export const RIDER_LOGIN_WINDOW_MS = 15 * 60 * 1000;
export const DEMO_RIDER_PHONE = "08000000011";

export interface RiderProfile {
  id: string;
  name: string;
  phone: string;
  approved: boolean;
}

export interface ActiveRiderSession {
  sessionId: string;
  rider: RiderProfile;
}

export type RiderLoginResult =
  | { ok: true; rider: RiderProfile }
  | {
      ok: false;
      code: "BAD_PIN" | "RATE_LIMITED" | "NOT_APPROVED";
      error: string;
      retryAfterSeconds?: number;
    };

function loginKey(phone: string): string {
  return `rider-login:${phone}`;
}

function tokenHash(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export async function authenticateRider(
  rawPhone: string,
  pin: string
): Promise<RiderLoginResult> {
  const phone = normalizePhone(rawPhone);
  const limitKey = loginKey(phone);
  const status = rateLimitStatus(limitKey, {
    limit: RIDER_LOGIN_LIMIT,
    windowMs: RIDER_LOGIN_WINDOW_MS,
  });
  if (!status.allowed) {
    return {
      ok: false,
      code: "RATE_LIMITED",
      error: `Too many PIN attempts for this phone. Try again in ${status.retryAfterSeconds}s.`,
      retryAfterSeconds: status.retryAfterSeconds,
    };
  }

  const rider = await getDb().rider.findUnique({
    where: { phone },
    select: {
      id: true,
      name: true,
      phone: true,
      approved: true,
      pinHash: true,
    },
  });
  if (!rider || !verifyPin(pin, rider.pinHash)) {
    recordRateLimitFailure(limitKey, {
      limit: RIDER_LOGIN_LIMIT,
      windowMs: RIDER_LOGIN_WINDOW_MS,
    });
    return { ok: false, code: "BAD_PIN", error: "Wrong phone or PIN." };
  }

  clearRateLimit(limitKey);
  if (!rider.approved) {
    return {
      ok: false,
      code: "NOT_APPROVED",
      error: "This rider account is waiting for admin approval.",
    };
  }
  return {
    ok: true,
    rider: {
      id: rider.id,
      name: rider.name,
      phone: rider.phone,
      approved: rider.approved,
    },
  };
}

export async function createRiderSession(
  riderId: string
): Promise<{ token: string; expiresAt: Date }> {
  const token = crypto.randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + RIDER_SESSION_TTL_MS);
  await getDb().riderSession.deleteMany({
    where: { expiresAt: { lte: new Date() } },
  });
  await getDb().riderSession.create({
    data: { tokenHash: tokenHash(token), riderId, expiresAt },
  });
  return { token, expiresAt };
}

export async function resolveRiderSession(
  token: string | undefined | null
): Promise<ActiveRiderSession | null> {
  if (!token) return null;
  const db = getDb();
  const session = await db.riderSession.findUnique({
    where: { tokenHash: tokenHash(token) },
    include: {
      rider: {
        select: { id: true, name: true, phone: true, approved: true },
      },
    },
  });
  if (!session) return null;
  if (session.expiresAt.getTime() <= Date.now()) {
    await db.riderSession.delete({ where: { id: session.id } }).catch(() => undefined);
    return null;
  }
  if (!session.rider.approved) {
    await db.riderSession
      .delete({ where: { id: session.id } })
      .catch(() => undefined);
    return null;
  }
  return { sessionId: session.id, rider: session.rider };
}

export async function deleteRiderSessionByToken(
  token: string | undefined | null
): Promise<void> {
  if (!token) return;
  await getDb().riderSession.deleteMany({ where: { tokenHash: tokenHash(token) } });
}

export async function endRiderSessions(riderId: string): Promise<number> {
  const result = await getDb().riderSession.deleteMany({ where: { riderId } });
  return result.count;
}

let demoRiderSeeded = false;
let demoRiderPinHash: string | null = null;

/**
 * One approved demo rider for judges, provisioned lazily in test mode so a
 * database seeded before riders existed still has one. Live mode never ships
 * a known PIN.
 */
export async function ensureDemoRider(): Promise<void> {
  if (getNovacMode() !== "test") return;
  if (process.env.SEED_DEMO_RIDER === "false") return;
  if (demoRiderSeeded) return;
  if (!demoRiderPinHash) demoRiderPinHash = hashPin("123456");
  await getDb().rider.upsert({
    where: { phone: DEMO_RIDER_PHONE },
    update: {},
    create: {
      name: "Nosh Demo Rider",
      phone: DEMO_RIDER_PHONE,
      pinHash: demoRiderPinHash,
      approved: true,
      bankCode: "058",
      accountNumber: "0123456789",
      accountName: "NOSH DEMO RIDER",
    },
  });
  demoRiderSeeded = true;
}
