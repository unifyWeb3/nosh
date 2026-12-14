import { NextResponse } from "next/server";
import { ApiError, jsonError } from "@/lib/api";
import { getRiderDashboard } from "@/lib/delivery";
import { getFeatureDelivery } from "@/lib/env";
import { requireRiderApi } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const session = await requireRiderApi();
    if (!getFeatureDelivery()) {
      throw new ApiError(503, "Delivery is disabled right now.", "FEATURE_OFF");
    }
    const dashboard = await getRiderDashboard(session.rider.id);
    if (!dashboard) {
      throw new ApiError(404, "Rider not found.", "NOT_FOUND");
    }
    return NextResponse.json(dashboard);
  } catch (error) {
    return jsonError(error);
  }
}
