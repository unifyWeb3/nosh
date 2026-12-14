import { NextResponse } from "next/server";
import { ApiError, jsonError, readJson } from "@/lib/api";
import { setStudentSession } from "@/lib/session";
import { attachGuestOrders } from "@/lib/student-account";
import {
  authenticateStudent,
  createStudentSession,
  ensureDemoStudent,
} from "@/lib/student-auth";
import { studentLoginSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const body = studentLoginSchema.parse(await readJson(request));
    await ensureDemoStudent().catch((error) => {
      console.error("[student-login] demo student seed failed", error);
    });
    const result = await authenticateStudent(body.phone, body.pin);
    if (!result.ok) {
      throw new ApiError(
        result.code === "RATE_LIMITED" ? 429 : 401,
        result.error,
        result.code
      );
    }

    const session = await createStudentSession(result.student.id);
    await setStudentSession(session.token);
    const attached = await attachGuestOrders(
      result.student.id,
      result.student.phone,
      body.orderReferences ?? []
    ).catch(() => 0);

    return NextResponse.json({ ok: true, student: result.student, attached });
  } catch (error) {
    return jsonError(error);
  }
}
