import crypto from "node:crypto";
import type { StaffRole } from "@prisma/client";
import { getDb } from "@/lib/db";
import { hashPin, verifyPin } from "@/lib/auth";
import { getNovacMode } from "@/lib/env";
import {
  clearRateLimit,
  rateLimitStatus,
  recordRateLimitFailure,
} from "@/lib/rate-limit";

export const STAFF_SESSION_TTL_MS = 12 * 60 * 60 * 1000;
export const STAFF_LOGIN_LIMIT = 5;
export const STAFF_LOGIN_WINDOW_MS = 15 * 60 * 1000;

export interface StaffKitchen {
  id: string;
  slug: string;
  name: string;
}

export interface ActiveVendorSession {
  sessionId: string;
  staffId: string;
  staffName: string;
  phone: string;
  role: StaffRole;
  vendorId: string;
  vendorName: string;
  vendorSlug: string;
  kitchens: StaffKitchen[];
}

export type StaffAuthResult =
  | {
      ok: true;
      staffId: string;
      staffName: string;
      role: StaffRole;
      vendorId: string;
      kitchens: StaffKitchen[];
    }
  | {
      ok: false;
      code: "BAD_PIN" | "RATE_LIMITED" | "NO_KITCHEN";
      error: string;
      retryAfterSeconds?: number;
    };

/** Store phone numbers as 0XXXXXXXXXX, the form the rest of the app uses. */
export function normalizeStaffPhone(value: string): string {
  const digits = value.replace(/\D/g, "");
  if (digits.startsWith("234") && digits.length === 13) {
    return `0${digits.slice(3)}`;
  }
  if (digits.length === 10) return `0${digits}`;
  return digits;
}

function loginKey(phone: string): string {
  return `vendor-staff-login:${phone}`;
}

function tokenHash(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export async function authenticateVendorStaff(
  rawPhone: string,
  pin: string
): Promise<StaffAuthResult> {
  const phone = normalizeStaffPhone(rawPhone);
  const limitKey = loginKey(phone);
  const status = rateLimitStatus(limitKey, {
    limit: STAFF_LOGIN_LIMIT,
    windowMs: STAFF_LOGIN_WINDOW_MS,
  });
  if (!status.allowed) {
    return {
      ok: false,
      code: "RATE_LIMITED",
      error: `Too many PIN attempts for this phone. Try again in ${status.retryAfterSeconds}s.`,
      retryAfterSeconds: status.retryAfterSeconds,
    };
  }

  const staff = await getDb().vendorStaff.findUnique({
    where: { phone },
    include: {
      links: {
        include: { vendor: { select: { id: true, slug: true, name: true } } },
        orderBy: { createdAt: "asc" },
      },
    },
  });

  if (!staff || !verifyPin(pin, staff.pinHash)) {
    recordRateLimitFailure(limitKey, {
      limit: STAFF_LOGIN_LIMIT,
      windowMs: STAFF_LOGIN_WINDOW_MS,
    });
    return { ok: false, code: "BAD_PIN", error: "Wrong phone or PIN." };
  }

  const kitchens = staff.links.map((link) => ({
    id: link.vendor.id,
    slug: link.vendor.slug,
    name: link.vendor.name,
  }));
  if (kitchens.length === 0) {
    return {
      ok: false,
      code: "NO_KITCHEN",
      error: "This account is not linked to a kitchen yet. Ask the admin.",
    };
  }

  clearRateLimit(limitKey);
  return {
    ok: true,
    staffId: staff.id,
    staffName: staff.name,
    role: staff.role,
    vendorId: kitchens[0].id,
    kitchens,
  };
}

export async function createVendorSession(
  staffId: string,
  vendorId: string
): Promise<{ token: string; expiresAt: Date }> {
  const token = crypto.randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + STAFF_SESSION_TTL_MS);
  await getDb().vendorSession.deleteMany({
    where: { expiresAt: { lte: new Date() } },
  });
  await getDb().vendorSession.create({
    data: { tokenHash: tokenHash(token), staffId, activeVendorId: vendorId, expiresAt },
  });
  return { token, expiresAt };
}

export async function resolveVendorSession(
  token: string | undefined | null
): Promise<ActiveVendorSession | null> {
  if (!token) return null;
  const db = getDb();
  const session = await db.vendorSession.findUnique({
    where: { tokenHash: tokenHash(token) },
    include: {
      staff: {
        include: {
          links: {
            include: { vendor: { select: { id: true, slug: true, name: true } } },
            orderBy: { createdAt: "asc" },
          },
        },
      },
      activeVendor: { select: { id: true, slug: true, name: true } },
    },
  });
  if (!session) return null;
  if (session.expiresAt.getTime() <= Date.now()) {
    await db.vendorSession.delete({ where: { id: session.id } }).catch(() => undefined);
    return null;
  }

  const kitchens = session.staff.links.map((link) => ({
    id: link.vendor.id,
    slug: link.vendor.slug,
    name: link.vendor.name,
  }));
  const active =
    kitchens.find((kitchen) => kitchen.id === session.activeVendorId) ?? kitchens[0];
  if (!active) {
    await db.vendorSession.delete({ where: { id: session.id } }).catch(() => undefined);
    return null;
  }
  if (active.id !== session.activeVendorId) {
    await db.vendorSession
      .update({ where: { id: session.id }, data: { activeVendorId: active.id } })
      .catch(() => undefined);
  }

  return {
    sessionId: session.id,
    staffId: session.staff.id,
    staffName: session.staff.name,
    phone: session.staff.phone,
    role: session.staff.role,
    vendorId: active.id,
    vendorName: active.name,
    vendorSlug: active.slug,
    kitchens,
  };
}

export async function deleteVendorSessionByToken(
  token: string | undefined | null
): Promise<void> {
  if (!token) return;
  await getDb().vendorSession.deleteMany({ where: { tokenHash: tokenHash(token) } });
}

export async function endVendorSession(id: string): Promise<boolean> {
  const result = await getDb().vendorSession.deleteMany({ where: { id } });
  return result.count > 0;
}

export async function endVendorSessionsForStaff(staffId: string): Promise<number> {
  const result = await getDb().vendorSession.deleteMany({ where: { staffId } });
  return result.count;
}

export async function switchVendorSession(
  sessionId: string,
  staffId: string,
  vendorId: string
): Promise<boolean> {
  const link = await getDb().vendorStaffVendor.findUnique({
    where: { staffId_vendorId: { staffId, vendorId } },
  });
  if (!link) return false;
  await getDb().vendorSession.updateMany({
    where: { id: sessionId, staffId },
    data: { activeVendorId: vendorId },
  });
  return true;
}

/**
 * Demo accounts for the seeded kitchens. They exist only in Novac test mode,
 * so a live deployment never ships a known PIN. The vendor login route calls
 * this lazily, which also covers a production database seeded before staff
 * accounts existed.
 */
let demoStaffSeeded = false;
let demoPinHash: string | null = null;

export async function ensureDemoStaff(): Promise<void> {
  if (getNovacMode() !== "test") return;
  if (process.env.SEED_DEMO_STAFF === "false") return;
  if (demoStaffSeeded) return;
  const db = getDb();
  const demos: Array<{
    name: string;
    phone: string;
    role: StaffRole;
    slugs: string[];
  }> = [
    { name: "Mama Put Owner", phone: "08000000001", role: "OWNER", slugs: ["mama-put"] },
    { name: "Suya Spot Owner", phone: "08000000002", role: "OWNER", slugs: ["suya-spot"] },
    { name: "Green Bowl Owner", phone: "08000000003", role: "OWNER", slugs: ["green-bowl"] },
    {
      name: "Nosh Demo Owner",
      phone: "08000000009",
      role: "OWNER",
      slugs: ["mama-put", "suya-spot", "green-bowl"],
    },
  ];

  for (const demo of demos) {
    const vendors = await db.vendor.findMany({
      where: { slug: { in: demo.slugs } },
      select: { id: true },
    });
    if (vendors.length === 0) continue;
    if (!demoPinHash) demoPinHash = hashPin("123456");
    const staff = await db.vendorStaff.upsert({
      where: { phone: demo.phone },
      update: {},
      create: {
        name: demo.name,
        phone: demo.phone,
        pinHash: demoPinHash,
        role: demo.role,
      },
      select: { id: true },
    });
    await db.vendorStaffVendor.createMany({
      data: vendors.map((vendor) => ({ staffId: staff.id, vendorId: vendor.id })),
      skipDuplicates: true,
    });
  }
  demoStaffSeeded = true;
}
