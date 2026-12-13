import { NextResponse } from "next/server";
import { ApiError, jsonError, readJson } from "@/lib/api";
import { getDb } from "@/lib/db";
import { requireAdminApi } from "@/lib/session";
import { menuCreateSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await requireAdminApi();
    const { id } = await context.params;
    const body = menuCreateSchema.parse(await readJson(request));
    const vendor = await getDb().vendor.findUnique({ where: { id }, select: { id: true } });
    if (!vendor) throw new ApiError(404, "Vendor not found.", "NOT_FOUND");

    const item = await getDb().menuItem.create({
      data: {
        vendorId: id,
        name: body.name,
        description: body.description ?? null,
        category: body.category,
        imageUrl: body.imageUrl ?? null,
        priceKobo: body.priceKobo,
        available: body.available,
        sortOrder: body.sortOrder,
      },
    });
    return NextResponse.json({ item }, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
