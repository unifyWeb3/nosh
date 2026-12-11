import { NextResponse } from "next/server";
import { jsonError, readJson, ApiError } from "@/lib/api";
import { verifyPin } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { rateLimit, requestIp } from "@/lib/rate-limit";
import { setVendorSession } from "@/lib/session";
import { vendorLoginSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const body = vendorLoginSchema.parse(await readJson(request));
    const ip = requestIp(request);
    const limit = rateLimit(`vendor-login:${ip}:${body.vendorSlug}`, {
      limit: 8,
      windowMs: 10 * 60 * 1000,
    });
    if (!limit.allowed) {
      throw new ApiError(
        429,
        `Too many PIN attempts. Try again in ${limit.retryAfterSeconds}s.`,
        "RATE_LIMITED"
      );
    }

    const vendor = await getDb().vendor.findUnique({
      where: { slug: body.vendorSlug },
      select: { id: true, slug: true, name: true, pinHash: true },
    });
    if (!vendor || !verifyPin(body.pin, vendor.pinHash)) {
      throw new ApiError(401, "Wrong PIN. Try again.", "BAD_PIN");
    }

    await setVendorSession(vendor.id);
    return NextResponse.json({
      vendor: { id: vendor.id, slug: vendor.slug, name: vendor.name },
    });
  } catch (error) {
    return jsonError(error);
  }
}
