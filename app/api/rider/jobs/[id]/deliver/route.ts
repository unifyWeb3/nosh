import { NextResponse } from "next/server";
import { ApiError, jsonError, readJson } from "@/lib/api";
import { markDeliveryDelivered } from "@/lib/delivery";
import { getFeatureDelivery } from "@/lib/env";
import { requireRiderApi } from "@/lib/session";
import { riderCodeSchema } from "@/lib/validation";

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
    const body = riderCodeSchema.parse(await readJson(request));
    const job = await markDeliveryDelivered(session.rider.id, id, body.code);
    return NextResponse.json({ ok: true, job });
  } catch (error) {
    return jsonError(error);
  }
}
