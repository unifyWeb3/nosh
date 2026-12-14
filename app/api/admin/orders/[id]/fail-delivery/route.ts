import { NextResponse } from "next/server";
import { jsonError, readJson } from "@/lib/api";
import { failDeliveryBeforePickup } from "@/lib/delivery";
import { requireAdminApi } from "@/lib/session";
import { failDeliverySchema } from "@/lib/validation";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await requireAdminApi();
    const { id } = await context.params;
    const body = failDeliverySchema.parse(await readJson(request).catch(() => ({})));
    const refund = await failDeliveryBeforePickup(id, { reason: body.reason });
    return NextResponse.json({ ok: refund.ok, refund });
  } catch (error) {
    return jsonError(error);
  }
}
