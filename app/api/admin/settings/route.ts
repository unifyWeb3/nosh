import { NextResponse } from "next/server";
import { jsonError, readJson } from "@/lib/api";
import { getDb } from "@/lib/db";
import { requireAdminApi } from "@/lib/session";
import { setPlatformFeeKobo } from "@/lib/settings";
import { settingsSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    await requireAdminApi();
    const body = settingsSchema.parse(await readJson(request));
    const value = await setPlatformFeeKobo(body.platformFeeKobo);
    return NextResponse.json({ platformFeeKobo: value });
  } catch (error) {
    return jsonError(error);
  }
}

export async function GET() {
  try {
    await requireAdminApi();
    const row = await getDb().setting.findUnique({
      where: { key: "platformFeeKobo" },
    });
    return NextResponse.json({ platformFeeKobo: row?.value ?? null });
  } catch (error) {
    return jsonError(error);
  }
}
