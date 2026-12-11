import { NextResponse, after } from "next/server";
import type { Prisma } from "@prisma/client";
import { getDb } from "@/lib/db";
import {
  isWebhookIpAllowed,
  processWebhookEvent,
  shouldRejectWebhook,
  storeWebhookEvent,
  webhookSourceIp,
} from "@/lib/webhooks";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(request: Request) {
  const sourceIp = webhookSourceIp(request);
  const ipAllowed = isWebhookIpAllowed(sourceIp);

  let body: unknown = null;
  const text = await request.text();
  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    body = { raw: text.slice(0, 20_000) };
  }

  let eventId: string;
  try {
    eventId = await storeWebhookEvent({ body, sourceIp, ipAllowed });
  } catch (error) {
    console.error("[webhook] could not store event", error);
    // Still return non-200 so Novac retries after a DB blip.
    return NextResponse.json(
      { received: false, error: "Could not store webhook." },
      { status: 500 }
    );
  }

  if (shouldRejectWebhook(ipAllowed)) {
    await getDb().webhookEvent.update({
      where: { id: eventId },
      data: {
        processedAt: new Date(),
        result: `rejected:ip ${sourceIp}`,
      },
    });
    return NextResponse.json(
      { received: false, error: "Source IP not allowed." },
      { status: 403 }
    );
  }

  // Acknowledge immediately, then verify. Novac has no signature header, so
  // the payload is a trigger only; state comes from Verify.
  after(async () => {
    try {
      await processWebhookEvent(eventId, body);
    } catch (error) {
      console.error("[webhook] background processing failed", error);
    }
  });

  return NextResponse.json({ received: true });
}

export async function GET() {
  return NextResponse.json({
    ok: true,
    message:
      "Novac webhook endpoint. Novac POSTs JSON here. No signature header; Verify is authoritative.",
  });
}
