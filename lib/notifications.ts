import type {
  Notification,
  NotificationChannel,
  NotificationEvent,
} from "@prisma/client";
import { getDb } from "@/lib/db";
import {
  emailProviderConfigured,
  getBrevoApiKey,
  getEmailProvider,
  getFeatureNotifications,
  getNotificationFromEmail,
  getNovacMode,
  getResendApiKey,
  getTermiiApiKey,
  getTermiiSenderId,
  getWhatsAppAccessToken,
  getWhatsAppApiVersion,
  getWhatsAppPhoneNumberId,
  smsProviderConfigured,
  whatsappProviderConfigured,
} from "@/lib/env";
import { getAppUrl } from "@/lib/env";
import {
  buildNotificationCopy,
  normalizePhoneNumber,
  type NotificationEventName,
} from "@/lib/notification-copy";
import { toOrderItems } from "@/lib/order-view";

export const NOTIFICATION_MAX_ATTEMPTS = 3;

export interface NotificationSendResult {
  status: "SENT" | "FAILED" | "SIMULATED";
  provider: string;
  providerMessageId?: string | null;
  error?: string | null;
}

export interface NotificationProvider {
  sendEmail(input: {
    to: string;
    subject: string;
    text: string;
    html: string;
  }): Promise<NotificationSendResult>;
  sendWhatsApp(input: {
    to: string;
    body: string;
  }): Promise<NotificationSendResult>;
  sendSms(input: { to: string; body: string }): Promise<NotificationSendResult>;
}

function fallbackEmailHtml(subject: string, text: string): string {
  const escape = (value: string) =>
    value
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;");
  const paragraphs = text
    .split(/\n{2,}/)
    .map((chunk) => chunk.trim())
    .filter(Boolean)
    .map(
      (chunk) =>
        `<p style="margin:0 0 14px;line-height:1.6">${escape(chunk).replace(
          /\n/g,
          "<br>"
        )}</p>`
    )
    .join("");
  return `<!doctype html><html><body style="font-family:system-ui,sans-serif;color:#17231b;max-width:560px;margin:24px auto;padding:0 16px"><h1 style="font-size:20px;margin:0 0 16px">${escape(
    subject
  )}</h1>${paragraphs}</body></html>`;
}

async function postJson(
  url: string,
  payload: unknown,
  headers: Record<string, string>,
  timeoutMs = 8000
): Promise<{ ok: boolean; status: number; json: unknown }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    const text = await response.text();
    let json: unknown = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = { raw: text.slice(0, 500) };
    }
    return { ok: response.ok, status: response.status, json };
  } finally {
    clearTimeout(timer);
  }
}

function errorFromJson(json: unknown, fallback: string): string {
  if (json && typeof json === "object") {
    const record = json as Record<string, unknown>;
    const message =
      record.message ??
      record.error ??
      (record.error_data as Record<string, unknown> | undefined)?.message;
    if (typeof message === "string" && message.trim()) {
      return message.trim().slice(0, 500);
    }
  }
  return fallback;
}

function stringField(json: unknown, ...paths: Array<string[]>): string | null {
  for (const path of paths) {
    let current: unknown = json;
    for (const key of path) {
      if (!current || typeof current !== "object") break;
      current = (current as Record<string, unknown>)[key];
    }
    if (typeof current === "string" && current.trim()) return current;
  }
  return null;
}

/** `Nosh <owner@example.com>` or `owner@example.com` to a Brevo sender. */
function parseSenderAddress(from: string): { name?: string; email: string } {
  const match = from.match(/^\s*(.*?)\s*<([^>]+)>\s*$/);
  if (!match) return { email: from.trim() };
  const name = match[1].replace(/^"|"$/g, "").trim();
  return name ? { name, email: match[2].trim() } : { email: match[2].trim() };
}

export const defaultNotificationProvider: NotificationProvider = {
  async sendEmail({ to, subject, text, html }) {
    const from = getNotificationFromEmail();
    const brevoKey = getBrevoApiKey();
    const resendKey = getResendApiKey();
    if (!from || (!brevoKey && !resendKey)) {
      return {
        status: "SIMULATED",
        provider: "none (email provider not configured)",
        error: "Email provider is not configured; message stored for audit.",
      };
    }

    if (brevoKey) {
      const response = await postJson(
        "https://api.brevo.com/v3/smtp/email",
        {
          sender: parseSenderAddress(from),
          to: [{ email: to }],
          subject,
          htmlContent: html,
          textContent: text,
        },
        { "api-key": brevoKey, Accept: "application/json" }
      );
      if (!response.ok) {
        return {
          status: "FAILED",
          provider: "brevo",
          error: errorFromJson(response.json, `Brevo HTTP ${response.status}`),
        };
      }
      return {
        status: "SENT",
        provider: "brevo",
        providerMessageId: stringField(response.json, ["messageId"]),
      };
    }

    const response = await postJson(
      "https://api.resend.com/emails",
      { from, to: [to], subject, text, html },
      { Authorization: `Bearer ${resendKey}` }
    );
    if (!response.ok) {
      return {
        status: "FAILED",
        provider: "resend",
        error: errorFromJson(response.json, `Resend HTTP ${response.status}`),
      };
    }
    return {
      status: "SENT",
      provider: "resend",
      providerMessageId: stringField(response.json, ["id"]),
    };
  },

  async sendWhatsApp({ to, body }) {
    const token = getWhatsAppAccessToken();
    const phoneNumberId = getWhatsAppPhoneNumberId();
    if (!token || !phoneNumberId) {
      return {
        status: "SIMULATED",
        provider: "none (WhatsApp Cloud API not configured)",
        error: "WhatsApp provider is not configured; message stored for audit.",
      };
    }
    const version = getWhatsAppApiVersion().startsWith("v")
      ? getWhatsAppApiVersion()
      : `v${getWhatsAppApiVersion()}`;
    const response = await postJson(
      `https://graph.facebook.com/${version}/${phoneNumberId}/messages`,
      {
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to,
        type: "text",
        text: { body },
      },
      { Authorization: `Bearer ${token}` }
    );
    if (!response.ok) {
      return {
        status: "FAILED",
        provider: "whatsapp-cloud-api",
        error: errorFromJson(
          response.json,
          `WhatsApp HTTP ${response.status}`
        ),
      };
    }
    return {
      status: "SENT",
      provider: "whatsapp-cloud-api",
      providerMessageId: stringField(response.json, ["messages", "0", "id"]),
    };
  },

  async sendSms({ to, body }) {
    const apiKey = getTermiiApiKey();
    const senderId = getTermiiSenderId();
    if (!apiKey || !senderId) {
      return {
        status: "SIMULATED",
        provider: "none (Termii not configured)",
        error: "SMS provider is not configured; message stored for audit.",
      };
    }
    const response = await postJson("https://api.ng.termii.com/api/sms/send", {
      to,
      from: senderId,
      sms: body,
      type: "plain",
      channel: "generic",
      api_key: apiKey,
    }, {});
    if (!response.ok) {
      return {
        status: "FAILED",
        provider: "termii",
        error: errorFromJson(response.json, `Termii HTTP ${response.status}`),
      };
    }
    return {
      status: "SENT",
      provider: "termii",
      providerMessageId: stringField(response.json, ["data", "id"], ["id"]),
    };
  },
};

export function enabledNotificationChannels(): NotificationChannel[] {
  if (!getFeatureNotifications()) return [];
  const channels: NotificationChannel[] = ["EMAIL"];
  if (whatsappProviderConfigured()) channels.push("WHATSAPP");
  if (smsProviderConfigured()) channels.push("SMS");
  return channels;
}

async function processRows(
  rows: Notification[],
  provider: NotificationProvider
): Promise<
  Array<{ notificationId: string; status: Notification["status"] }>
> {
  const db = getDb();
  const results: Array<{
    notificationId: string;
    status: Notification["status"];
  }> = [];

  for (const row of rows) {
    const claimed = await db.notification.updateMany({
      where: {
        id: row.id,
        status: { in: ["PENDING", "FAILED"] },
        attempts: { lt: NOTIFICATION_MAX_ATTEMPTS },
      },
      data: { status: "PROCESSING", attempts: { increment: 1 }, error: null },
    });
    if (claimed.count === 0) continue;

    let result: NotificationSendResult;
    try {
      if (row.channel === "EMAIL") {
        result = await provider.sendEmail({
          to: row.recipient,
          subject: row.subject ?? "Nosh order update",
          text: row.body,
          html: row.htmlBody ?? fallbackEmailHtml(row.subject ?? "Nosh order update", row.body),
        });
      } else if (row.channel === "WHATSAPP") {
        result = await provider.sendWhatsApp({
          to: row.recipient,
          body: row.body,
        });
      } else {
        result = await provider.sendSms({
          to: row.recipient,
          body: row.body,
        });
      }
    } catch (error) {
      result = {
        status: "FAILED",
        provider: row.channel === "EMAIL" ? getEmailProvider() ?? "none" : row.channel === "WHATSAPP" ? "whatsapp-cloud-api" : "termii",
        error:
          error instanceof Error
            ? error.message.slice(0, 500)
            : "Notification provider request failed.",
      };
    }

    const updated = await db.notification.update({
      where: { id: row.id },
      data: {
        status: result.status,
        provider: result.provider,
        providerMessageId: result.providerMessageId ?? null,
        error: result.error ?? null,
        sentAt: result.status === "SENT" || result.status === "SIMULATED" ? new Date() : null,
      },
    });
    results.push({ notificationId: updated.id, status: updated.status });
  }
  return results;
}

export async function processPendingNotifications(
  options: {
    limit?: number;
    orderId?: string;
    provider?: NotificationProvider;
  } = {}
): Promise<Array<{ notificationId: string; status: Notification["status"] }>> {
  const rows = await getDb().notification.findMany({
    where: {
      status: { in: ["PENDING", "FAILED"] },
      attempts: { lt: NOTIFICATION_MAX_ATTEMPTS },
      ...(options.orderId ? { orderId: options.orderId } : {}),
    },
    orderBy: { createdAt: "asc" },
    take: options.limit ?? 10,
  });
  return processRows(rows, options.provider ?? defaultNotificationProvider);
}

export async function dispatchNotificationsForOrder(
  orderId: string,
  options: { provider?: NotificationProvider } = {}
): Promise<
  Array<{ notificationId: string; status: Notification["status"] }>
> {
  return processPendingNotifications({
    orderId,
    limit: 10,
    provider: options.provider,
  });
}

/**
 * Queue one notification per enabled channel for an order event, then try to
 * send them immediately. Dedupe is by order + event + channel, so repeated
 * transitions (webhook retries, polls) never spam the student.
 */
export async function queueOrderNotification(
  orderId: string,
  event: NotificationEvent,
  options: {
    reason?: string;
    channels?: NotificationChannel[];
    dispatch?: boolean;
    provider?: NotificationProvider;
  } = {}
): Promise<Notification[]> {
  const db = getDb();
  const order = await db.order.findUnique({
    where: { id: orderId },
    include: {
      vendor: { select: { name: true, prepMinutes: true, kind: true } },
      rider: { select: { name: true } },
    },
  });
  if (!order) return [];

  const channels = options.channels ?? enabledNotificationChannels();
  if (channels.length === 0) return [];

  const snapshot = {
    reference: order.reference,
    vendorName: order.vendor.name,
    customerName: order.customerName,
    pickupCode: order.pickupCode,
    pickupSlot: order.pickupSlot,
    totalKobo: order.totalKobo,
    subtotalKobo: order.subtotalKobo,
    platformFeeKobo: order.platformFeeKobo,
    prepMinutes: order.vendor.prepMinutes,
    specialInstructions: order.specialInstructions,
    collectorName: order.collectorName,
    fulfilment: order.fulfilment,
    deliveryZoneName: order.deliveryZoneName,
    deliveryLandmark: order.deliveryLandmark,
    deliveryFeeKobo: order.deliveryFeeKobo,
    deliveryCode: order.deliveryCode,
    riderName: order.rider?.name ?? null,
    ticket: order.vendor.kind === "TRANSPORT",
    items: toOrderItems(order.itemsJson).map((item) => ({
      name: item.name,
      quantity: item.quantity,
      priceKobo: item.priceKobo,
      modifiers: item.modifiers,
    })),
    rejectionReason: order.rejectionReason,
  };
  const copy = buildNotificationCopy(snapshot, event as NotificationEventName, {
    appUrl: getAppUrl(),
    reason: options.reason,
    simulated: event === "REFUNDED" && getNovacMode() === "test",
  });

  const rows: Notification[] = [];
  for (const channel of channels) {
    const recipient =
      channel === "EMAIL"
        ? order.customerEmail.trim().toLowerCase()
        : normalizePhoneNumber(order.customerPhone);
    if (!recipient) continue;

    const row = await db.notification.upsert({
      where: { dedupeKey: `${order.id}:${event}:${channel}` },
      create: {
        orderId: order.id,
        channel,
        event,
        recipient,
        subject: channel === "EMAIL" ? copy.subject : null,
        body: copy.text,
        htmlBody: channel === "EMAIL" ? copy.html : null,
        dedupeKey: `${order.id}:${event}:${channel}`,
      },
      update: {},
    });
    rows.push(row);
  }

  if (options.dispatch !== false) {
    await dispatchNotificationsForOrder(order.id, {
      provider: options.provider,
    }).catch((error) => {
      console.error("[notifications] dispatch failed", error);
    });
  }
  return rows;
}

/** Queue + dispatch without ever failing the caller's transition. */
export async function queueAndDispatchOrderNotification(
  orderId: string,
  event: NotificationEvent,
  options: {
    reason?: string;
    channels?: NotificationChannel[];
    provider?: NotificationProvider;
  } = {}
): Promise<Notification[]> {
  try {
    return await queueOrderNotification(orderId, event, options);
  } catch (error) {
    console.error("[notifications] queue failed", error);
    return [];
  }
}

export function notificationConfigSummary() {
  return {
    enabled: getFeatureNotifications(),
    provider: getEmailProvider(),
    email: emailProviderConfigured(),
    whatsapp: whatsappProviderConfigured(),
    sms: smsProviderConfigured(),
  };
}
