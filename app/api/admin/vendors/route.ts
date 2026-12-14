import { NextResponse } from "next/server";
import { ApiError, jsonError, readJson } from "@/lib/api";
import { hashPin } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { getNovacMode } from "@/lib/env";
import { novacGateway } from "@/lib/novac";
import { requireAdminApi } from "@/lib/session";
import { vendorCreateSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

function slugify(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 50);
}

export async function POST(request: Request) {
  try {
    await requireAdminApi();
    const body = vendorCreateSchema.parse(await readJson(request));
    const db = getDb();
    const slug = body.slug ?? slugify(body.name);
    if (!slug) throw new ApiError(400, "Could not derive a vendor slug.");

    const exists = await db.vendor.findUnique({ where: { slug }, select: { id: true } });
    if (exists) {
      throw new ApiError(409, "A vendor with that slug already exists.", "SLUG_TAKEN");
    }

    let accountName = body.payoutAccountName ?? null;
    let simulatedNameCheck = false;
    if (body.payoutBankCode && body.payoutAccountNumber) {
      const check = await novacGateway
        .verifyAccount({
          bankCode: body.payoutBankCode,
          accountNumber: body.payoutAccountNumber,
          currency: "NGN",
        })
        .catch(() => null);
      if (check?.ok && check.accountName) {
        accountName = check.accountName;
      } else if (getNovacMode() === "test") {
        accountName = accountName ?? "SIMULATED ACCOUNT";
        simulatedNameCheck = true;
      } else {
        throw new ApiError(
          422,
          check?.error ??
            check?.message ??
            "Bank name check failed. Save the vendor without payout details and try again.",
          "NAME_CHECK_FAILED"
        );
      }
    }

    const vendor = await db.vendor.create({
      data: {
        slug,
        name: body.name,
        kind: body.kind,
        location: body.location,
        prepMinutes: body.prepMinutes,
        isOpen: true,
        pinHash: hashPin(body.pin),
        payoutBankCode: body.payoutBankCode ?? null,
        payoutAccountNumber: body.payoutAccountNumber ?? null,
        payoutAccountName: accountName,
        splitReferenceCode: body.splitReferenceCode ?? null,
        menuItems: body.menu?.length
          ? {
              create: body.menu.map((item, index) => ({
                name: item.name,
                description: item.description ?? null,
                priceKobo: item.priceKobo,
                sortOrder: index,
              })),
            }
          : undefined,
      },
      select: { id: true, slug: true, name: true, menuItems: true },
    });

    return NextResponse.json({ vendor, simulatedNameCheck }, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
