import { cookies } from "next/headers";
import { ApiError } from "@/lib/api";
import {
  createSessionToken,
  readSessionToken,
  type SessionPayload,
} from "@/lib/auth";

export const ADMIN_COOKIE = "nosh_admin";
export const VENDOR_COOKIE = "nosh_vendor";
const SESSION_TTL_SECONDS = 60 * 60 * 12;

function cookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  };
}

export async function setAdminSession(): Promise<void> {
  const token = createSessionToken({ kind: "admin" }, SESSION_TTL_SECONDS);
  (await cookies()).set(ADMIN_COOKIE, token, cookieOptions());
}

export async function setVendorSession(vendorId: string): Promise<void> {
  const token = createSessionToken(
    { kind: "vendor", vendorId },
    SESSION_TTL_SECONDS
  );
  (await cookies()).set(VENDOR_COOKIE, token, cookieOptions());
}

export async function clearAdminSession(): Promise<void> {
  (await cookies()).delete(ADMIN_COOKIE);
}

export async function clearVendorSession(): Promise<void> {
  (await cookies()).delete(VENDOR_COOKIE);
}

export async function adminSession(): Promise<SessionPayload | null> {
  const token = (await cookies()).get(ADMIN_COOKIE)?.value;
  const session = readSessionToken(token);
  return session?.kind === "admin" ? session : null;
}

export async function vendorSession(): Promise<SessionPayload | null> {
  const token = (await cookies()).get(VENDOR_COOKIE)?.value;
  const session = readSessionToken(token);
  return session?.kind === "vendor" && session.vendorId ? session : null;
}

export async function requireAdminApi(): Promise<SessionPayload> {
  const session = await adminSession();
  if (!session) {
    throw new ApiError(401, "Admin login required.", "UNAUTHORIZED");
  }
  return session;
}

export async function requireVendorApi(): Promise<SessionPayload & { vendorId: string }> {
  const session = await vendorSession();
  if (!session?.vendorId) {
    throw new ApiError(401, "Vendor login required.", "UNAUTHORIZED");
  }
  return session as SessionPayload & { vendorId: string };
}
