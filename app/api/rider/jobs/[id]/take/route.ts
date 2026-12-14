import { NextResponse } from "next/server";
import { ApiError, jsonError } from "@/lib/api";
import { takeDeliveryJob } from "@/lib/delivery";
import { getFeatureDelivery } from "@/lib/env";
import { requireRiderApi } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const session = await requireRiderApi();
    if (!getFeatureDelivery()) {
      throw new ApiError(503, "Delivery is disabled right now.", "FEATURE_OFF");
    }
    const { id } = await context.params;
    const job = await takeDeliveryJob(session.rider.id, id);
    return NextResponse.json({ ok: true, job });
  } catch (error) {
    return jsonError(error);
  }
}
