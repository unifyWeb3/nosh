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

export const STUDENT_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const STUDENT_LOGIN_LIMIT = 5;
export const STUDENT_LOGIN_WINDOW_MS = 15 * 60 * 1000;

export interface StudentProfile {
  id: string;
  name: string;
  phone: string;
  email: string | null;
}

export interface ActiveStudentSession {
  sessionId: string;
  student: StudentProfile;
}

export type StudentLoginResult =
  | { ok: true; student: StudentProfile }
  | {
      ok: false;
      code: "BAD_PIN" | "RATE_LIMITED";
      error: string;
      retryAfterSeconds?: number;
    };

function loginKey(phone: string): string {
  return `student-login:${phone}`;
}

function tokenHash(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export async function registerStudent(input: {
  name: string;
  phone: string;
  pin: string;
  email?: string | null;
}): Promise<
  { ok: true; student: StudentProfile } | { ok: false; error: string }
> {
  const phone = normalizePhone(input.phone);
  if (phone.length < 11) {
    return { ok: false, error: "Use a Nigerian mobile number, e.g. 08012345678." };
  }
  const db = getDb();
  const existing = await db.student.findUnique({
    where: { phone },
    select: { id: true },
  });
  if (existing) {
    return {
      ok: false,
      error: "An account already uses that phone. Sign in instead.",
    };
  }

  try {
    const student = await db.student.create({
      data: {
        name: input.name.trim(),
        phone,
        email: input.email?.trim().toLowerCase() || null,
        pinHash: hashPin(input.pin),
      },
      select: { id: true, name: true, phone: true, email: true },
    });
    return { ok: true, student };
  } catch (error) {
    if (
      typeof error === "object" &&
      error &&
      "code" in error &&
      (error as { code?: string }).code === "P2002"
    ) {
      return {
        ok: false,
        error: "An account already uses that phone. Sign in instead.",
      };
    }
    throw error;
  }
}

export async function authenticateStudent(
  rawPhone: string,
  pin: string
): Promise<StudentLoginResult> {
  const phone = normalizePhone(rawPhone);
  const limitKey = loginKey(phone);
  const status = rateLimitStatus(limitKey, {
    limit: STUDENT_LOGIN_LIMIT,
    windowMs: STUDENT_LOGIN_WINDOW_MS,
  });
  if (!status.allowed) {
    return {
      ok: false,
      code: "RATE_LIMITED",
      error: `Too many PIN attempts for this phone. Try again in ${status.retryAfterSeconds}s.`,
      retryAfterSeconds: status.retryAfterSeconds,
    };
  }

  const student = await getDb().student.findUnique({
    where: { phone },
    select: { id: true, name: true, phone: true, email: true, pinHash: true },
  });
  if (!student || !verifyPin(pin, student.pinHash)) {
    recordRateLimitFailure(limitKey, {
      limit: STUDENT_LOGIN_LIMIT,
      windowMs: STUDENT_LOGIN_WINDOW_MS,
    });
    return { ok: false, code: "BAD_PIN", error: "Wrong phone or PIN." };
  }

  clearRateLimit(limitKey);
  return {
    ok: true,
    student: {
      id: student.id,
      name: student.name,
      phone: student.phone,
      email: student.email,
    },
  };
}

export async function createStudentSession(
  studentId: string
): Promise<{ token: string; expiresAt: Date }> {
  const token = crypto.randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + STUDENT_SESSION_TTL_MS);
  await getDb().studentSession.deleteMany({
    where: { expiresAt: { lte: new Date() } },
  });
  await getDb().studentSession.create({
    data: { tokenHash: tokenHash(token), studentId, expiresAt },
  });
  return { token, expiresAt };
}

export async function resolveStudentSession(
  token: string | undefined | null
): Promise<ActiveStudentSession | null> {
  if (!token) return null;
  const db = getDb();
  const session = await db.studentSession.findUnique({
    where: { tokenHash: tokenHash(token) },
    include: {
      student: { select: { id: true, name: true, phone: true, email: true } },
    },
  });
  if (!session) return null;
  if (session.expiresAt.getTime() <= Date.now()) {
    await db.studentSession
      .delete({ where: { id: session.id } })
      .catch(() => undefined);
    return null;
  }
  return { sessionId: session.id, student: session.student };
}

export async function deleteStudentSessionByToken(
  token: string | undefined | null
): Promise<void> {
  if (!token) return;
  await getDb().studentSession.deleteMany({ where: { tokenHash: tokenHash(token) } });
}

export async function endStudentSession(id: string): Promise<boolean> {
  const result = await getDb().studentSession.deleteMany({ where: { id } });
  return result.count > 0;
}

let demoStudentSeeded = false;
let demoStudentPinHash: string | null = null;

/**
 * One demo student for judges, provisioned lazily in test mode so a database
 * seeded before student accounts existed still has it.
 */
export async function ensureDemoStudent(): Promise<void> {
  if (getNovacMode() !== "test") return;
  if (process.env.SEED_DEMO_STUDENT === "false") return;
  if (demoStudentSeeded) return;
  if (!demoStudentPinHash) demoStudentPinHash = hashPin("123456");
  await getDb().student.upsert({
    where: { phone: "08000000010" },
    update: {},
    create: {
      name: "Ada Obi",
      phone: "08000000010",
      email: "ada.obi@example.com",
      pinHash: demoStudentPinHash,
    },
  });
  demoStudentSeeded = true;
}
