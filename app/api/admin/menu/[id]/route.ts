import { NextResponse } from "next/server";
import { ApiError, jsonError, readJson } from "@/lib/api";
import { getDb } from "@/lib/db";
import { requireAdminApi } from "@/lib/session";
import { menuUpdateSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await requireAdminApi();
    const { id } = await context.params;
    const body = menuUpdateSchema.parse(await readJson(request));
    const exists = await getDb().menuItem.findUnique({ where: { id } });
    if (!exists) throw new ApiError(404, "Menu item not found.", "NOT_FOUND");

    const item = await getDb().menuItem.update({
      where: { id },
      data: {
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.description !== undefined
          ? { description: body.description }
          : {}),
        ...(body.category !== undefined ? { category: body.category } : {}),
        ...(body.imageUrl !== undefined ? { imageUrl: body.imageUrl } : {}),
        ...(body.priceKobo !== undefined ? { priceKobo: body.priceKobo } : {}),
        ...(body.available !== undefined ? { available: body.available } : {}),
        ...(body.sortOrder !== undefined ? { sortOrder: body.sortOrder } : {}),
      },
    });
    return NextResponse.json({ item });
  } catch (error) {
    return jsonError(error);
  }
}
