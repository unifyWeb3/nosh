import { NextResponse } from "next/server";
import { jsonError } from "@/lib/api";
import { requireVendorApi } from "@/lib/session";
import { getDb } from "@/lib/db";
import { vendorSettingsSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

export async function PATCH(request: Request) {
  try {
    const session = await requireVendorApi();
    const body = vendorSettingsSchema.parse(await request.json());
    const vendor = await getDb().vendor.update({
      where: { id: session.vendorId },
      data: { isOpen: body.isOpen },
      select: { id: true, isOpen: true },
    });
    return NextResponse.json({ vendor });
  } catch (error) {
    return jsonError(error);
  }
}
