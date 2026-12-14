import { NextResponse } from "next/server";
import { ApiError, jsonError, readJson } from "@/lib/api";
import { requireStudentApi } from "@/lib/session";
import { saveStudentSpot } from "@/lib/student-account";
import { studentSpotSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const session = await requireStudentApi();
    const body = studentSpotSchema.parse(await readJson(request));
    const result = await saveStudentSpot(session.student.id, body);
    if (!result.ok) {
      throw new ApiError(409, result.error, "SPOT_LIMIT");
    }
    return NextResponse.json({ ok: true, spot: result.spot }, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
