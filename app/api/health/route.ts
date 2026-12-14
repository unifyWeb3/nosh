import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import {
  envPresence,
  getFeaturePayouts,
  getFeatureSplit,
  getFeatureTickets,
  getFeatureVirtualAccount,
  getNovacMode,
  novacKeysPresent,
} from "@/lib/env";
import { novacConfigSummary } from "@/lib/novac";
import { notificationConfigSummary } from "@/lib/notifications";

export const dynamic = "force-dynamic";

export async function GET() {
  let dbOk = false;
  let dbError: string | null = null;
  try {
    await getDb().$queryRaw`SELECT 1`;
    dbOk = true;
  } catch (error) {
    dbError = error instanceof Error ? error.message : "Database unavailable";
  }

  const config = novacConfigSummary();
  return NextResponse.json(
    {
      ok: dbOk,
      db: dbOk ? "ok" : "error",
      dbError,
      novacKeysPresent: novacKeysPresent(),
      mode: getNovacMode(),
      novac: {
        baseUrl: config.baseUrl,
        initiateKey: config.initiateKey,
        verifyKey: config.verifyKey,
      },
      features: {
        virtualAccount: getFeatureVirtualAccount(),
        payouts: getFeaturePayouts(),
        split: getFeatureSplit(),
        tickets: getFeatureTickets(),
        notifications: notificationConfigSummary(),
      },
      env: envPresence(),
      time: new Date().toISOString(),
    },
    { status: dbOk ? 200 : 503 }
  );
}
