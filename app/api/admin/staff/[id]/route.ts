import { NextResponse } from "next/server";
import { ApiError, jsonError, readJson } from "@/lib/api";
import { hashPin } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { requireAdminApi } from "@/lib/session";
import { staffUpdateSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await requireAdminApi();
    const { id } = await context.params;
    const body = staffUpdateSchema.parse(await readJson(request));
    const db = getDb();
    const staff = await db.vendorStaff.findUnique({ where: { id } });
    if (!staff) throw new ApiError(404, "Staff account not found.", "NOT_FOUND");

    let vendorIds: string[] | undefined;
    if (body.vendorIds) {
      const unique = [...new Set(body.vendorIds)];
      const vendors = await db.vendor.findMany({
        where: { id: { in: unique } },
        select: { id: true },
      });
      if (vendors.length !== unique.length) {
        throw new ApiError(400, "One of the selected kitchens does not exist.", "BAD_VENDOR");
      }
      vendorIds = unique;
    }

    await db.$transaction(async (tx) => {
      await tx.vendorStaff.update({
        where: { id },
        data: {
          ...(body.name ? { name: body.name } : {}),
          ...(body.role ? { role: body.role } : {}),
          ...(body.pin ? { pinHash: hashPin(body.pin) } : {}),
        },
      });
      if (vendorIds) {
        await tx.vendorStaffVendor.deleteMany({ where: { staffId: id } });
        await tx.vendorStaffVendor.createMany({
          data: vendorIds.map((vendorId) => ({ staffId: id, vendorId })),
        });
      }
      // A reset PIN must end every existing session for that person.
      if (body.pin) {
        await tx.vendorSession.deleteMany({ where: { staffId: id } });
      }
      // Moving an active session off a kitchen it no longer has is handled
      // by resolveVendorSession, which falls back to a linked kitchen.
    });

    return NextResponse.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await requireAdminApi();
    const { id } = await context.params;
    const db = getDb();
    await db.vendorStaff.delete({ where: { id } }).catch(() => undefined);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}
