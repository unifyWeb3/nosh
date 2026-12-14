import { NextResponse } from "next/server";
import { ApiError, jsonError, readJson } from "@/lib/api";
import { hashPin } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { requireAdminApi } from "@/lib/session";
import { staffCreateSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    await requireAdminApi();
    const body = staffCreateSchema.parse(await readJson(request));
    const db = getDb();
    const vendorIds = [...new Set(body.vendorIds)];
    const vendors = await db.vendor.findMany({
      where: { id: { in: vendorIds } },
      select: { id: true },
    });
    if (vendors.length !== vendorIds.length) {
      throw new ApiError(400, "One of the selected kitchens does not exist.", "BAD_VENDOR");
    }
    const existing = await db.vendorStaff.findUnique({
      where: { phone: body.phone },
      select: { id: true },
    });
    if (existing) {
      throw new ApiError(
        409,
        "A staff account with that phone already exists.",
        "PHONE_TAKEN"
      );
    }

    const staff = await db.vendorStaff.create({
      data: {
        name: body.name,
        phone: body.phone,
        pinHash: hashPin(body.pin),
        role: body.role,
        links: {
          create: vendorIds.map((vendorId) => ({ vendorId })),
        },
      },
      select: {
        id: true,
        name: true,
        phone: true,
        role: true,
        links: { select: { vendorId: true } },
      },
    });

    return NextResponse.json(
      {
        staff: {
          id: staff.id,
          name: staff.name,
          phone: staff.phone,
          role: staff.role,
          vendorIds: staff.links.map((link) => link.vendorId),
        },
      },
      { status: 201 }
    );
  } catch (error) {
    return jsonError(error);
  }
}
