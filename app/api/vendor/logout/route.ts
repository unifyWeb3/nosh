import { NextResponse } from "next/server";
import { clearVendorSession } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function POST() {
  await clearVendorSession();
  return NextResponse.json({ ok: true });
}
