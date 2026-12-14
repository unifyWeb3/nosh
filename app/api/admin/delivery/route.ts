import { NextResponse } from "next/server";
import { jsonError } from "@/lib/api";
import { getAdminDeliveryData } from "@/lib/delivery";
import { syncPendingDeliveryRefunds } from "@/lib/delivery";
import { requireAdminApi } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await requireAdminApi();
    await syncPendingDeliveryRefunds({ limit: 10 }).catch((error) => {
      console.error("[admin] partial refund sync failed", error);
    });
    return NextResponse.json(await getAdminDeliveryData());
  } catch (error) {
    return jsonError(error);
  }
}
