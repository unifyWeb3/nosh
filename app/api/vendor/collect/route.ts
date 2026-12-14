import { NextResponse } from "next/server";
import { jsonError, readJson } from "@/lib/api";
import { getOrderById } from "@/lib/order-queries";
import { serializeOrder } from "@/lib/order-view";
import { collectOrderByCode } from "@/lib/order-actions";
import { requireVendorApi } from "@/lib/session";
import { vendorCollectSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const session = await requireVendorApi();
    const body = vendorCollectSchema.parse(await readJson(request));
    const collected = await collectOrderByCode(session.vendorId, body.code);
    const withRelations = await getOrderById(collected.id);
    return NextResponse.json({
      order: withRelations
        ? serializeOrder(withRelations, { includeDeliveryCode: false })
        : null,
    });
  } catch (error) {
    return jsonError(error);
  }
}
