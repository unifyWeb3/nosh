import { NextResponse } from "next/server";
import { autoRejectStaleOrders } from "@/lib/auto-reject";
import { getCronSecret } from "@/lib/env";
import { expireUncollectedOrders } from "@/lib/expiry";
import { processPendingNotifications } from "@/lib/notifications";
import { expireUnusedTickets } from "@/lib/tickets";

export const dynamic = "force-dynamic";

/**
 * Optional cron hook. The 10-minute rule is also enforced lazily on the vendor
 * dashboard, student order page and admin page, because a free Vercel cron
 * cannot run every minute. Protect with CRON_SECRET.
 */
async function run(request: Request) {
  const secret = getCronSecret();
  if (!secret) {
    return NextResponse.json(
      { error: "CRON_SECRET is not configured. Lazy auto-reject still runs." },
      { status: 503 }
    );
  }
  const auth = request.headers.get("authorization");
  const provided = auth?.startsWith("Bearer ") ? auth.slice(7) : null;
  if (provided !== secret) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }
  const results = await autoRejectStaleOrders({ limit: 100 });
  const expiredOrders = await expireUncollectedOrders({ limit: 100 }).catch(() => []);
  const expiredTickets = await expireUnusedTickets({ limit: 100 }).catch(() => []);
  const notifications = await processPendingNotifications({ limit: 25 }).catch(
    (error) => {
      console.error("[cron] notification dispatch failed", error);
      return [] as Array<{ notificationId: string; status: never }>;
    }
  );
  return NextResponse.json({
    ok: true,
    processed: results.length,
    results,
    expired: expiredOrders.length,
    ticketsExpired: expiredTickets.length,
    notificationsProcessed: notifications.length,
  });
}

export async function GET(request: Request) {
  return run(request);
}

export async function POST(request: Request) {
  return run(request);
}
