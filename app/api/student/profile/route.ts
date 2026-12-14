import { NextResponse } from "next/server";
import { jsonError, readJson } from "@/lib/api";
import { requireStudentApi } from "@/lib/session";
import { updateStudentProfile } from "@/lib/student-account";
import { studentProfileSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

export async function PATCH(request: Request) {
  try {
    const session = await requireStudentApi();
    const body = studentProfileSchema.parse(await readJson(request));
    const student = await updateStudentProfile(session.student.id, body);
    return NextResponse.json({ ok: true, student });
  } catch (error) {
    return jsonError(error);
  }
}
