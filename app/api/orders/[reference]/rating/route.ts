import { NextResponse } from "next/server";
import { jsonError, readJson } from "@/lib/api";
import { rateCollectedOrder } from "@/lib/ratings";
import { ratingSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ reference: string }> }
) {
  try {
    const { reference } = await context.params;
    const body = ratingSchema.parse(await readJson(request));
    const rating = await rateCollectedOrder(reference, body);
    return NextResponse.json({ rating }, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
