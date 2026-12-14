import { NextResponse } from "next/server";
import { jsonError } from "@/lib/api";
import { requireStudentApi } from "@/lib/session";
import { getStudentDashboard } from "@/lib/student-account";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const session = await requireStudentApi();
    const dashboard = await getStudentDashboard(session.student.id);
    if (!dashboard) {
      return NextResponse.json({ error: "Account not found." }, { status: 404 });
    }
    return NextResponse.json(dashboard);
  } catch (error) {
    return jsonError(error);
  }
}
