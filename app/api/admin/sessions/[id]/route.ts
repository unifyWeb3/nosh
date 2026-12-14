import { NextResponse } from "next/server";
import { jsonError } from "@/lib/api";
import { requireAdminApi } from "@/lib/session";
import { endVendorSession } from "@/lib/staff-auth";

export const dynamic = "force-dynamic";

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await requireAdminApi();
    const { id } = await context.params;
    const ended = await endVendorSession(id);
    return NextResponse.json({ ok: true, ended });
  } catch (error) {
    return jsonError(error);
  }
}
