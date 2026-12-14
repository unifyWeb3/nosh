import { NextResponse } from "next/server";
import { ApiError, jsonError, readJson } from "@/lib/api";
import { getOrderById } from "@/lib/order-queries";
import { serializeOrder } from "@/lib/order-view";
import { acceptOrder, markOrderReady } from "@/lib/order-actions";
import { refundOrder } from "@/lib/refunds";
import { requireVendorApi } from "@/lib/session";
import { vendorActionSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const session = await requireVendorApi();
    const { id } = await context.params;
    const body = vendorActionSchema.parse(await readJson(request));

    if (body.action === "reject") {
      const owned = await getOrderById(id);
      if (!owned || owned.vendorId !== session.vendorId) {
        throw new ApiError(404, "Order not found in this kitchen.", "NOT_FOUND");
      }
      const refund = await refundOrder(id, {
        source: "VENDOR",
        reason: body.reason,
      });
      const updated = await getOrderById(id);
      return NextResponse.json({
        order: updated
          ? serializeOrder(updated, { includeDeliveryCode: false })
          : null,
        refund,
      });
    }

    const updated =
      body.action === "accept"
        ? await acceptOrder(session.vendorId, id)
        : await markOrderReady(session.vendorId, id);

    const withRelations = await getOrderById(updated.id);
    return NextResponse.json({
      order: withRelations
        ? serializeOrder(withRelations, { includeDeliveryCode: false })
        : null,
    });
  } catch (error) {
    return jsonError(error);
  }
}
