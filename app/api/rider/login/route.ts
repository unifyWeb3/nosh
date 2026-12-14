import { NextResponse } from "next/server";
import { ApiError, jsonError, readJson } from "@/lib/api";
import {
  authenticateRider,
  createRiderSession,
  ensureDemoRider,
} from "@/lib/rider-auth";
import { setRiderSession } from "@/lib/session";
import { riderLoginSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const body = riderLoginSchema.parse(await readJson(request));
    await ensureDemoRider().catch((error) => {
      console.error("[rider-login] demo rider seed failed", error);
    });

    const result = await authenticateRider(body.phone, body.pin);
    if (!result.ok) {
      throw new ApiError(
        result.code === "RATE_LIMITED" ? 429 : 401,
        result.error,
        result.code
      );
    }

    const session = await createRiderSession(result.rider.id);
    await setRiderSession(session.token);
    return NextResponse.json({
      ok: true,
      rider: result.rider,
    });
  } catch (error) {
    return jsonError(error);
  }
}
