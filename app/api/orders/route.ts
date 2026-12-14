import { NextResponse } from "next/server";
import { jsonError, readJson } from "@/lib/api";
import { createOrderWithCheckout } from "@/lib/orders";
import { studentSession } from "@/lib/session";
import { orderCreateSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const body = orderCreateSchema.parse(await readJson(request));
    const student = await studentSession().catch(() => null);
    const result = await createOrderWithCheckout({
      ...body,
      studentId: student?.student.id ?? null,
    });

    if (!result.ok) {
      return NextResponse.json(
        {
          error: result.error,
          ...(result.orderReference
            ? { orderReference: result.orderReference }
            : {}),
        },
        { status: result.orderReference ? 502 : 400 }
      );
    }

    return NextResponse.json(
      {
        orderReference: result.orderReference,
        paymentRedirectUrl: result.paymentRedirectUrl,
        splitUsed: result.splitUsed,
        splitFellBack: result.splitFellBack,
      },
      { status: 201 }
    );
  } catch (error) {
    return jsonError(error);
  }
}
