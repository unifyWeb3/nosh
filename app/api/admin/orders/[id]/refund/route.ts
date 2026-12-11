import { NextResponse } from "next/server";
import { jsonError, readJson } from "@/lib/api";
import { getOrderById } from "@/lib/order-queries";
import { serializeOrder } from "@/lib/order-view";
import { refundOrder } from "@/lib/refunds";
import { requireAdminApi } from "@/lib/session";
import { refundSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await requireAdminApi();
    const { id } = await context.params;
    let body: { reason?: string } = {};
    try {
      body = refundSchema.parse(await readJson(request));
    } catch {
      // Empty body is allowed for an admin refund.
    }

    const result = await refundOrder(id, {
      source: "ADMIN",
      reason: body.reason ?? "Refunded by Nosh admin",
    });
    const order = await getOrderById(id);
    return NextResponse.json({
      refund: result,
      order: order ? serializeOrder(order) : null,
    });
  } catch (error) {
    return jsonError(error);
  }
}
