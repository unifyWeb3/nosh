import { NextResponse } from "next/server";
import { jsonError } from "@/lib/api";
import { loadBankList } from "@/lib/banks";
import { requireAdminApi } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await requireAdminApi();
    const list = await loadBankList();
    return NextResponse.json(list);
  } catch (error) {
    return jsonError(error);
  }
}
