import { NextResponse } from "next/server";
import { jsonError } from "@/lib/api";
import { runRiderPayouts } from "@/lib/payouts";
import { requireAdminApi } from "@/lib/session";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST() {
  try {
    await requireAdminApi();
    const result = await runRiderPayouts();
    if (result.disabled) {
      return NextResponse.json(
        {
          error:
            "Payouts are disabled. Set FEATURE_PAYOUTS=true to run settlements.",
          results: [],
        },
        { status: 503 }
      );
    }
    return NextResponse.json(result);
  } catch (error) {
    return jsonError(error);
  }
}
