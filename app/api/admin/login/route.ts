import { NextResponse } from "next/server";
import { ApiError, jsonError, readJson } from "@/lib/api";
import { safeEqual } from "@/lib/auth";
import { getAdminPassword } from "@/lib/env";
import { rateLimit, requestIp } from "@/lib/rate-limit";
import { setAdminSession } from "@/lib/session";
import { adminLoginSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const configured = getAdminPassword();
    if (!configured) {
      throw new ApiError(
        503,
        "ADMIN_PASSWORD is not configured on the server.",
        "ADMIN_NOT_CONFIGURED"
      );
    }

    const body = adminLoginSchema.parse(await readJson(request));
    const ip = requestIp(request);
    const limit = rateLimit(`admin-login:${ip}`, {
      limit: 10,
      windowMs: 10 * 60 * 1000,
    });
    if (!limit.allowed) {
      throw new ApiError(
        429,
        `Too many attempts. Try again in ${limit.retryAfterSeconds}s.`,
        "RATE_LIMITED"
      );
    }

    if (!safeEqual(body.password, configured)) {
      throw new ApiError(401, "Wrong admin password.", "BAD_PASSWORD");
    }

    await setAdminSession();
    return NextResponse.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}
