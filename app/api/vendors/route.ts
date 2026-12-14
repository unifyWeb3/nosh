import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { jsonError } from "@/lib/api";

export const dynamic = "force-dynamic";

/** Public kitchen list used by the landing page and the vendor sign-in picker. */
export async function GET() {
  try {
    const vendors = await getDb().vendor.findMany({
      orderBy: [{ isOpen: "desc" }, { name: "asc" }],
      select: {
        id: true,
        slug: true,
        name: true,
        kind: true,
        location: true,
        isOpen: true,
        prepMinutes: true,
        opensAtMinutes: true,
        closesAtMinutes: true,
      },
    });
    return NextResponse.json({ vendors });
  } catch (error) {
    return jsonError(error);
  }
}
