import { NextResponse } from "next/server";
import { ApiError, jsonError, readJson } from "@/lib/api";
import { hashPin } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { requireAdminApi } from "@/lib/session";
import { riderCreateSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    await requireAdminApi();
    const body = riderCreateSchema.parse(await readJson(request));
    const db = getDb();
    const existing = await db.rider.findUnique({
      where: { phone: body.phone },
      select: { id: true },
    });
    if (existing) {
      throw new ApiError(
        409,
        "A rider with that phone already exists.",
        "PHONE_TAKEN"
      );
    }
    const rider = await db.rider.create({
      data: {
        name: body.name,
        phone: body.phone,
        pinHash: hashPin(body.pin),
        approved: body.approved ?? false,
        bankCode: body.bankCode ?? null,
        accountNumber: body.accountNumber ?? null,
        accountName: body.accountName ?? null,
      },
      select: {
        id: true,
        name: true,
        phone: true,
        approved: true,
        bankCode: true,
        accountNumber: true,
        accountName: true,
      },
    });
    return NextResponse.json({ rider }, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
