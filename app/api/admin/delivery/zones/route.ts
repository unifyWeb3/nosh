import { NextResponse } from "next/server";
import { jsonError, readJson } from "@/lib/api";
import { createDeliveryZone } from "@/lib/delivery";
import { requireAdminApi } from "@/lib/session";
import { deliveryZoneCreateSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    await requireAdminApi();
    const body = deliveryZoneCreateSchema.parse(await readJson(request));
    const zone = await createDeliveryZone(body);
    return NextResponse.json({ zone }, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
