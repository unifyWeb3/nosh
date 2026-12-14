import { NextResponse } from "next/server";
import { ApiError, jsonError, readJson } from "@/lib/api";
import { setVendorSession } from "@/lib/session";
import {
  authenticateVendorStaff,
  createVendorSession,
  ensureDemoStaff,
} from "@/lib/staff-auth";
import { staffLoginSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const body = staffLoginSchema.parse(await readJson(request));
    // Demo staff for seeded kitchens are created on first use in test mode.
    await ensureDemoStaff().catch((error) => {
      console.error("[vendor-login] demo staff seed failed", error);
    });

    const result = await authenticateVendorStaff(body.phone, body.pin);
    if (!result.ok) {
      throw new ApiError(
        result.code === "RATE_LIMITED" ? 429 : 401,
        result.error,
        result.code
      );
    }

    const session = await createVendorSession(result.staffId, result.vendorId);
    await setVendorSession(session.token);
    return NextResponse.json({
      ok: true,
      staff: { name: result.staffName, role: result.role },
      vendorId: result.vendorId,
      kitchens: result.kitchens,
    });
  } catch (error) {
    return jsonError(error);
  }
}
