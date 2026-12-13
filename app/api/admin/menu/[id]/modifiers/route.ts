import { NextResponse } from "next/server";
import { ApiError, jsonError, readJson } from "@/lib/api";
import { getDb } from "@/lib/db";
import { requireAdminApi } from "@/lib/session";
import { modifierCreateSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await requireAdminApi();
    const { id } = await context.params;
    const body = modifierCreateSchema.parse(await readJson(request));
    const item = await getDb().menuItem.findUnique({
      where: { id },
      select: { id: true, _count: { select: { modifiers: true } } },
    });
    if (!item) throw new ApiError(404, "Menu item not found.", "NOT_FOUND");

    const modifier = await getDb().menuItemModifier.create({
      data: {
        menuItemId: id,
        name: body.name,
        priceKobo: body.priceKobo,
        sortOrder: item._count.modifiers,
      },
    });
    return NextResponse.json({ modifier }, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
