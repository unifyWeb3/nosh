import { NextResponse } from "next/server";
import { jsonError } from "@/lib/api";
import { clearStudentSession } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function POST() {
  try {
    await clearStudentSession();
    return NextResponse.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}
