import { NextResponse } from "next/server";
import { jsonError, readJson } from "@/lib/api";
import { getNovacMode } from "@/lib/env";
import { novacGateway } from "@/lib/novac";
import { requireAdminApi } from "@/lib/session";
import { nameCheckSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

/**
 * Live account-name check used to unlock the send button. In test mode, when
 * Novac has no name-check support, the response is marked simulated instead of
 * pretending the check succeeded. The payout itself is then recorded SIMULATED.
 */
export async function POST(request: Request) {
  try {
    await requireAdminApi();
    const body = nameCheckSchema.parse(await readJson(request));
    const result = await novacGateway
      .verifyAccount({
        bankCode: body.bankCode,
        accountNumber: body.accountNumber,
        currency: "NGN",
      })
      .catch((error) => ({
        ok: false,
        accountName: null,
        httpStatus: null,
        keyKind: null,
        message: null,
        error: error instanceof Error ? error.message : "Name check failed.",
        raw: null,
      }));

    if (result.ok && result.accountName) {
      return NextResponse.json({
        ok: true,
        simulated: false,
        accountName: result.accountName,
      });
    }

    if (getNovacMode() === "test") {
      return NextResponse.json({
        ok: true,
        simulated: true,
        accountName: body.accountName ?? "SIMULATED ACCOUNT",
        warning:
          result.error ??
          result.message ??
          "Novac name check is unavailable in test mode. Payouts will be recorded as SIMULATED.",
      });
    }

    return NextResponse.json(
      {
        ok: false,
        simulated: false,
        error: result.error ?? result.message ?? "Bank name check failed.",
      },
      { status: 422 }
    );
  } catch (error) {
    return jsonError(error);
  }
}
