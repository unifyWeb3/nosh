import { NextResponse } from "next/server";
import { ApiError, jsonError } from "@/lib/api";
import { requireStudentApi } from "@/lib/session";
import { deleteStudentSpot } from "@/lib/student-account";

export const dynamic = "force-dynamic";

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const session = await requireStudentApi();
    const { id } = await context.params;
    const deleted = await deleteStudentSpot(session.student.id, id);
    if (!deleted) {
      throw new ApiError(404, "Saved spot not found.", "NOT_FOUND");
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}
