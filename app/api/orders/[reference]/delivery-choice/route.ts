import { NextResponse } from "next/server";
import { ApiError, jsonError, readJson } from "@/lib/api";
import {
  keepWaitingForRider,
  switchDeliveryOrderToPickup,
} from "@/lib/delivery";
import { getFeatureDelivery } from "@/lib/env";
import { getOrderByReference } from "@/lib/order-queries";
import { orderTimeline, serializeOrder } from "@/lib/order-view";
import { deliveryChoiceSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ reference: string }> }
) {
  try {
    if (!getFeatureDelivery()) {
      throw new ApiError(503, "Delivery is disabled right now.", "FEATURE_OFF");
    }
    const { reference } = await context.params;
    const body = deliveryChoiceSchema.parse(await readJson(request));

    const existing = await getOrderByReference(reference);
    if (!existing) {
      throw new ApiError(404, "No order found for that reference.", "NOT_FOUND");
    }

    if (body.choice === "WAIT") {
      await keepWaitingForRider(existing.id);
    } else {
      await switchDeliveryOrderToPickup(existing.id);
    }

    const order = await getOrderByReference(reference);
    if (!order) {
      throw new ApiError(404, "No order found for that reference.", "NOT_FOUND");
    }
    const view = serializeOrder(order);
    return NextResponse.json({
      ok: true,
      order: view,
      timeline: orderTimeline(view),
    });
  } catch (error) {
    return jsonError(error);
  }
}
