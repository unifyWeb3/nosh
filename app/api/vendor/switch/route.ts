import { NextResponse } from "next/server";
import { jsonError, readJson } from "@/lib/api";
import { requireVendorApi } from "@/lib/session";
import { switchVendorSession } from "@/lib/staff-auth";
import { vendorSwitchSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const session = await requireVendorApi();
    const body = vendorSwitchSchema.parse(await readJson(request));
    const switched = await switchVendorSession(
      session.sessionId,
      session.staffId,
      body.vendorId
    );
    if (!switched) {
      return NextResponse.json(
        { error: "This account is not linked to that kitchen." },
        { status: 403 }
      );
    }
    return NextResponse.json({ ok: true, vendorId: body.vendorId });
  } catch (error) {
    return jsonError(error);
  }
}
