import { cookies } from "next/headers";
import { ApiError } from "@/lib/api";
import {
  createSessionToken,
  readSessionToken,
  type SessionPayload,
} from "@/lib/auth";
import {
  deleteVendorSessionByToken,
  resolveVendorSession,
  type ActiveVendorSession,
} from "@/lib/staff-auth";
import {
  deleteStudentSessionByToken,
  resolveStudentSession,
  STUDENT_SESSION_TTL_MS,
  type ActiveStudentSession,
} from "@/lib/student-auth";
import {
  deleteRiderSessionByToken,
  resolveRiderSession,
  RIDER_SESSION_TTL_MS,
  type ActiveRiderSession,
} from "@/lib/rider-auth";

export const ADMIN_COOKIE = "nosh_admin";
export const VENDOR_COOKIE = "nosh_vendor";
export const STUDENT_COOKIE = "nosh_student";
export const RIDER_COOKIE = "nosh_rider";
const SESSION_TTL_SECONDS = 60 * 60 * 12;

function cookieOptions(maxAgeSeconds = SESSION_TTL_SECONDS) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: maxAgeSeconds,
  };
}

export async function setAdminSession(): Promise<void> {
  const token = createSessionToken({ kind: "admin" }, SESSION_TTL_SECONDS);
  (await cookies()).set(ADMIN_COOKIE, token, cookieOptions());
}

export async function setVendorSession(token: string): Promise<void> {
  (await cookies()).set(VENDOR_COOKIE, token, cookieOptions());
}

export async function setStudentSession(token: string): Promise<void> {
  (await cookies()).set(
    STUDENT_COOKIE,
    token,
    cookieOptions(Math.floor(STUDENT_SESSION_TTL_MS / 1000))
  );
}

export async function setRiderSession(token: string): Promise<void> {
  (await cookies()).set(
    RIDER_COOKIE,
    token,
    cookieOptions(Math.floor(RIDER_SESSION_TTL_MS / 1000))
  );
}

export async function clearRiderSession(): Promise<void> {
  const token = (await cookies()).get(RIDER_COOKIE)?.value;
  await deleteRiderSessionByToken(token).catch(() => undefined);
  (await cookies()).delete(RIDER_COOKIE);
}

export async function clearStudentSession(): Promise<void> {
  const token = (await cookies()).get(STUDENT_COOKIE)?.value;
  await deleteStudentSessionByToken(token).catch(() => undefined);
  (await cookies()).delete(STUDENT_COOKIE);
}

export async function clearAdminSession(): Promise<void> {
  (await cookies()).delete(ADMIN_COOKIE);
}

export async function clearVendorSession(): Promise<void> {
  const token = (await cookies()).get(VENDOR_COOKIE)?.value;
  await deleteVendorSessionByToken(token).catch(() => undefined);
  (await cookies()).delete(VENDOR_COOKIE);
}

export async function adminSession(): Promise<SessionPayload | null> {
  const token = (await cookies()).get(ADMIN_COOKIE)?.value;
  const session = readSessionToken(token);
  return session?.kind === "admin" ? session : null;
}

export async function vendorSession(): Promise<ActiveVendorSession | null> {
  const token = (await cookies()).get(VENDOR_COOKIE)?.value;
  return resolveVendorSession(token);
}

export async function studentSession(): Promise<ActiveStudentSession | null> {
  const token = (await cookies()).get(STUDENT_COOKIE)?.value;
  return resolveStudentSession(token);
}

export async function riderSession(): Promise<ActiveRiderSession | null> {
  const token = (await cookies()).get(RIDER_COOKIE)?.value;
  return resolveRiderSession(token);
}

export async function requireRiderApi(): Promise<ActiveRiderSession> {
  const session = await riderSession();
  if (!session) {
    throw new ApiError(401, "Rider login required.", "UNAUTHORIZED");
  }
  return session;
}

export async function requireStudentApi(): Promise<ActiveStudentSession> {
  const session = await studentSession();
  if (!session) {
    throw new ApiError(401, "Student login required.", "UNAUTHORIZED");
  }
  return session;
}

export async function requireAdminApi(): Promise<SessionPayload> {
  const session = await adminSession();
  if (!session) {
    throw new ApiError(401, "Admin login required.", "UNAUTHORIZED");
  }
  return session;
}

export async function requireVendorApi(): Promise<ActiveVendorSession> {
  const session = await vendorSession();
  if (!session) {
    throw new ApiError(401, "Vendor login required.", "UNAUTHORIZED");
  }
  return session;
}
