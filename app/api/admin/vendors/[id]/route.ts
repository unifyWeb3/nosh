import { NextResponse } from "next/server";
import { ApiError, jsonError, readJson } from "@/lib/api";
import { hashPin } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { getNovacMode } from "@/lib/env";
import { novacGateway } from "@/lib/novac";
import { requireAdminApi } from "@/lib/session";
import { vendorUpdateSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await requireAdminApi();
    const { id } = await context.params;
    const body = vendorUpdateSchema.parse(await readJson(request));
    const db = getDb();
    const vendor = await db.vendor.findUnique({ where: { id } });
    if (!vendor) throw new ApiError(404, "Vendor not found.", "NOT_FOUND");

    const bankCode = body.payoutBankCode ?? vendor.payoutBankCode;
    const accountNumber = body.payoutAccountNumber ?? vendor.payoutAccountNumber;
    let accountName = body.payoutAccountName ?? vendor.payoutAccountName;
    let simulatedNameCheck = false;

    if (body.payoutBankCode || body.payoutAccountNumber) {
      if (!bankCode || !accountNumber) {
        throw new ApiError(
          400,
          "Both a bank and a 10-digit account number are required.",
          "BANK_DETAILS_INCOMPLETE"
        );
      }
      const check = await novacGateway
        .verifyAccount({ bankCode, accountNumber, currency: "NGN" })
        .catch(() => null);
      if (check?.ok && check.accountName) {
        accountName = check.accountName;
      } else if (getNovacMode() === "test") {
        accountName = accountName ?? "SIMULATED ACCOUNT";
        simulatedNameCheck = true;
      } else {
        throw new ApiError(
          422,
          check?.error ?? check?.message ?? "Bank name check failed.",
          "NAME_CHECK_FAILED"
        );
      }
    }

    const updated = await db.vendor.update({
      where: { id },
      data: {
        ...(body.isOpen !== undefined ? { isOpen: body.isOpen } : {}),
        ...(body.prepMinutes !== undefined ? { prepMinutes: body.prepMinutes } : {}),
        ...(body.opensAtMinutes !== undefined
          ? { opensAtMinutes: body.opensAtMinutes }
          : {}),
        ...(body.closesAtMinutes !== undefined
          ? { closesAtMinutes: body.closesAtMinutes }
          : {}),
        ...(body.pin ? { pinHash: hashPin(body.pin) } : {}),
        ...(body.payoutBankCode ? { payoutBankCode: body.payoutBankCode } : {}),
        ...(body.payoutAccountNumber
          ? { payoutAccountNumber: body.payoutAccountNumber }
          : {}),
        ...(body.payoutBankCode || body.payoutAccountNumber
          ? { payoutAccountName: accountName }
          : {}),
        ...(body.splitReferenceCode !== undefined
          ? { splitReferenceCode: body.splitReferenceCode || null }
          : {}),
      },
      include: { menuItems: true },
    });

    return NextResponse.json({
      vendor: {
        id: updated.id,
        slug: updated.slug,
        name: updated.name,
        isOpen: updated.isOpen,
        prepMinutes: updated.prepMinutes,
        opensAtMinutes: updated.opensAtMinutes,
        closesAtMinutes: updated.closesAtMinutes,
        payoutBankCode: updated.payoutBankCode,
        payoutAccountNumber: updated.payoutAccountNumber,
        payoutAccountName: updated.payoutAccountName,
        splitReferenceCode: updated.splitReferenceCode,
        menuItems: updated.menuItems,
      },
      simulatedNameCheck,
    });
  } catch (error) {
    return jsonError(error);
  }
}
