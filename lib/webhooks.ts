import type { Prisma } from "@prisma/client";
import { getDb } from "@/lib/db";
import { getEnforceWebhookIp, getNovacMode, getWebhookAllowedIp } from "@/lib/env";
import { isSuccessfulWebhookBody, novacGateway, type NovacGateway } from "@/lib/novac";
import { syncPaymentFromNovac } from "@/lib/payments";
import { asRecord } from "@/lib/novac";

export function webhookSourceIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0]?.trim() ?? "unknown";
  return request.headers.get("x-real-ip")?.trim() ?? "unknown";
}

function normalizeIp(ip: string): string {
  return ip
    .replace(/^\[|\]$/g, "")
    .replace(/^::ffff:/, "")
    .split(":")[0]
    .trim();
}

export function isWebhookIpAllowed(
  sourceIp: string,
  allowed = getWebhookAllowedIp()
): boolean {
  const normalized = normalizeIp(sourceIp);
  const allowedList = allowed
    .split(",")
    .map((entry) => normalizeIp(entry))
    .filter(Boolean);
  return allowedList.includes(normalized);
}

/**
 * Test mode logs an IP mismatch but accepts the event. Live mode rejects only
 * when ENFORCE_WEBHOOK_IP=true. Novac has no signature header; IP is the only
 * transport-level check.
 */
export function shouldRejectWebhook(ipAllowed: boolean): boolean {
  return getNovacMode() === "live" && getEnforceWebhookIp() && !ipAllowed;
}

export function extractWebhookReference(body: unknown): string | null {
  const root = asRecord(body);
  const data = asRecord(root?.data);
  const reference =
    data?.transactionReference ??
    data?.reference ??
    data?.transactionRef ??
    root?.transactionReference;
  return typeof reference === "string" && reference.trim().length > 0
    ? reference.trim()
    : null;
}

export function webhookNotifyType(body: unknown): string | null {
  const root = asRecord(body);
  const value = root?.notifyType ?? root?.notify_type;
  return typeof value === "string" ? value : null;
}

export interface WebhookProcessResult {
  result: string;
  changed: boolean;
  reason: string | null;
}

export async function processWebhookEvent(
  webhookEventId: string,
  body: unknown,
  options: { gateway?: NovacGateway } = {}
): Promise<WebhookProcessResult> {
  const root = asRecord(body);
  const notify = root?.notify;
  const notifyType = webhookNotifyType(body);
  const reference = extractWebhookReference(body);

  let result = "ignored";
  let changed = false;
  let reason: string | null = null;

  if (notify && notify !== "transaction") {
    result = `ignored:notify=${String(notify)}`;
    reason = "Only transaction notifications affect orders.";
  } else if (!reference) {
    result = "ignored:no-reference";
    reason = "Webhook did not include a transaction reference.";
  } else {
    try {
      // The webhook is a trigger only. State comes from Verify, except that
      // a successful webhook also counts as payment evidence alongside
      // channel/card/transfer details in the Verify response.
      const sync = await syncPaymentFromNovac(reference, {
        source: "WEBHOOK",
        gateway: options.gateway ?? novacGateway,
        force: true,
        successfulWebhookReceived: isSuccessfulWebhookBody(body, reference),
      });
      changed = sync.changed;
      if (sync.paymentId === null) {
        result = "ignored:unknown-reference";
        reason = sync.reason;
      } else if (sync.changed) {
        result = `verified:${sync.status}`;
      } else {
        result = `verified:no-change:${sync.status ?? "unknown"}`;
        reason = sync.reason;
      }
    } catch (error) {
      result = "error";
      reason = error instanceof Error ? error.message : "Unknown webhook error";
    }
  }

  try {
    await getDb().webhookEvent.update({
      where: { id: webhookEventId },
      data: {
        processedAt: new Date(),
        result: reason ? `${result} (${reason})`.slice(0, 500) : result,
      },
    });
  } catch (error) {
    console.error("[webhook] could not update event", error);
  }

  return { result, changed, reason };
}

export async function storeWebhookEvent(input: {
  body: unknown;
  sourceIp: string;
  ipAllowed: boolean;
}): Promise<string> {
  const event = await getDb().webhookEvent.create({
    data: {
      body: input.body as Prisma.InputJsonValue,
      sourceIp: input.sourceIp,
      ipAllowed: input.ipAllowed,
    },
  });
  return event.id;
}
