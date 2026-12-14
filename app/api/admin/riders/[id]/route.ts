import { NextResponse } from "next/server";
import { ApiError, jsonError, readJson } from "@/lib/api";
import { hashPin } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { endRiderSessions } from "@/lib/rider-auth";
import { requireAdminApi } from "@/lib/session";
import { riderUpdateSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await requireAdminApi();
    const { id } = await context.params;
    const body = riderUpdateSchema.parse(await readJson(request));
    const db = getDb();
    const rider = await db.rider.findUnique({ where: { id } });
    if (!rider) throw new ApiError(404, "Rider not found.", "NOT_FOUND");

    await db.rider.update({
      where: { id },
      data: {
        ...(body.name ? { name: body.name } : {}),
        ...(body.approved !== undefined ? { approved: body.approved } : {}),
        ...(body.pin ? { pinHash: hashPin(body.pin) } : {}),
        ...(body.bankCode !== undefined ? { bankCode: body.bankCode } : {}),
        ...(body.accountNumber !== undefined
          ? { accountNumber: body.accountNumber }
          : {}),
        ...(body.accountName !== undefined
          ? { accountName: body.accountName }
          : {}),
      },
    });

    // Revoking approval or resetting a PIN must end every live rider session.
    if (body.pin || body.approved === false) {
      await endRiderSessions(id).catch(() => undefined);
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}
