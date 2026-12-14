import { NextResponse } from "next/server";
import { jsonError, readJson } from "@/lib/api";
import {
  deactivateDeliveryZone,
  updateDeliveryZone,
} from "@/lib/delivery";
import { requireAdminApi } from "@/lib/session";
import { deliveryZoneUpdateSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await requireAdminApi();
    const { id } = await context.params;
    const body = deliveryZoneUpdateSchema.parse(await readJson(request));
    const zone = await updateDeliveryZone(id, body);
    return NextResponse.json({ zone });
  } catch (error) {
    return jsonError(error);
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await requireAdminApi();
    const { id } = await context.params;
    await deactivateDeliveryZone(id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}
