import { NextResponse } from "next/server";
import { ApiError, jsonError, readJson } from "@/lib/api";
import { setStudentSession } from "@/lib/session";
import { attachGuestOrders } from "@/lib/student-account";
import { createStudentSession, registerStudent } from "@/lib/student-auth";
import { studentRegisterSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const body = studentRegisterSchema.parse(await readJson(request));
    const created = await registerStudent(body);
    if (!created.ok) {
      throw new ApiError(409, created.error, "PHONE_TAKEN");
    }

    const session = await createStudentSession(created.student.id);
    await setStudentSession(session.token);
    const attached = await attachGuestOrders(
      created.student.id,
      created.student.phone,
      body.orderReferences ?? []
    ).catch(() => 0);

    return NextResponse.json(
      { ok: true, student: created.student, attached },
      { status: 201 }
    );
  } catch (error) {
    return jsonError(error);
  }
}
