import { formatNaira } from "@/lib/money";

export type NotificationEventName =
  | "PAID"
  | "ACCEPTED"
  | "READY"
  | "REJECTED"
  | "REFUNDED"
  | "PAYMENT_FAILED";

export interface NotificationOrderSnapshot {
  reference: string;
  vendorName: string;
  customerName: string;
  pickupCode: string;
  pickupSlot: string;
  totalKobo: number;
  items: Array<{ name: string; quantity: number }>;
  rejectionReason?: string | null;
}

export interface NotificationCopy {
  subject: string;
  text: string;
}

const EVENT_LABELS: Record<string, string> = {
  PAID: "paid — waiting for the kitchen to accept",
  ACCEPTED: "accepted — the kitchen is preparing it",
  READY: "ready for pickup",
  REJECTED: "could not be accepted",
  REFUNDED: "refunded",
  PAYMENT_FAILED: "payment was not confirmed",
};

function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] || "there";
}

export function normalizePhoneNumber(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (!digits) return "";
  // Nigerian numbers: 0803… → 234803…, 803… → 234803….
  if (digits.startsWith("234")) return digits;
  if (digits.startsWith("0")) return `234${digits.slice(1)}`;
  if (/^[789]\d{9}$/.test(digits)) return `234${digits}`;
  return digits;
}

export function buildWhatsAppLink(phone: string, message: string): string {
  const digits = normalizePhoneNumber(phone);
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

export function buildSmsLink(phone: string, message: string): string {
  const target = phone.trim().replace(/\s+/g, "");
  return `sms:${target}?&body=${encodeURIComponent(message)}`;
}

export function buildNotificationCopy(
  order: NotificationOrderSnapshot,
  event: NotificationEventName,
  options: { appUrl: string; reason?: string | null; simulated?: boolean }
): NotificationCopy {
  const trackingUrl = `${options.appUrl.replace(/\/+$/, "")}/o/${order.reference}`;
  const itemLines =
    order.items.length > 0
      ? order.items.map((item) => `${item.quantity}× ${item.name}`).join(", ")
      : "your items";
  const reason = options.reason?.trim() || order.rejectionReason?.trim() || null;

  const showCode =
    event === "PAID" || event === "ACCEPTED" || event === "READY";
  const codeLine = showCode
    ? `\nPickup code: ${order.pickupCode}`
    : "";

  let subject = "";
  let lead = "";
  let detail = "";

  switch (event) {
    case "PAID":
      subject = `Payment confirmed — ${order.vendorName} has your order`;
      lead = `Good news, ${firstName(order.customerName)}: Novac confirmed your payment.`;
      detail =
        `${order.vendorName} has ${itemLines} (${formatNaira(
          order.totalKobo
        )}) and has 10 minutes to accept it.`;
      break;
    case "ACCEPTED":
      subject = `Your order was accepted — ${order.vendorName}`;
      lead = `Your order has been accepted by ${order.vendorName}.`;
      detail = `Pickup: ${order.pickupSlot}. We'll tell you when it's ready.`;
      break;
    case "READY":
      subject = `Ready for pickup — ${order.vendorName}`;
      lead = `Your order is ready at ${order.vendorName}.`;
      detail = `Show this code at the counter. It works once.`;
      break;
    case "REJECTED":
      subject = `Your order couldn't be accepted — ${order.vendorName}`;
      lead = `Sorry, ${firstName(order.customerName)} — ${order.vendorName} could not accept your order.`;
      detail = reason
        ? `${reason}. A refund has been started for ${formatNaira(order.totalKobo)}.`
        : `A refund has been started for ${formatNaira(order.totalKobo)}.`;
      break;
    case "REFUNDED":
      subject = `Refund update — ${order.reference}`;
      lead = `Your Nosh order ${order.reference} has been refunded.`;
      detail = options.simulated
        ? `Amount: ${formatNaira(
            order.totalKobo
          )} (simulated in Novac test mode — no real money moved).`
        : `Amount: ${formatNaira(order.totalKobo)}. Your bank may take a little while to show it.`;
      if (reason) detail += `\nReason: ${reason}`;
      break;
    case "PAYMENT_FAILED":
      subject = `Payment wasn't confirmed — ${order.reference}`;
      lead = `Novac did not confirm a payment for order ${order.reference}.`;
      detail =
        "Nothing was sent to the kitchen. You can place a fresh order when you're ready.";
      break;
  }

  const text = [
    lead,
    detail,
    `Order: ${order.reference} · ${itemLines} · ${formatNaira(order.totalKobo)}${codeLine}`,
    `Track it here: ${trackingUrl}`,
    "",
    "— Nosh",
  ]
    .filter((line) => line !== "")
    .join("\n");

  return { subject, text };
}

/**
 * One message describing the order's current state, for the free wa.me /
 * sms: deep links on the tracking page. No provider account needed.
 */
export function buildOrderUpdateMessage(
  order: NotificationOrderSnapshot & { status: string },
  appUrl: string
): string {
  const trackingUrl = `${appUrl.replace(/\/+$/, "")}/o/${order.reference}`;
  const label = EVENT_LABELS[order.status] ?? order.status.toLowerCase();
  const showCode = ["PAID", "ACCEPTED", "READY"].includes(order.status);
  return [
    `Hi ${firstName(order.customerName)}, your Nosh order from ${
      order.vendorName
    } (${order.reference}) is ${label}.`,
    showCode ? `Pickup code: ${order.pickupCode}` : "",
    `Track it: ${trackingUrl}`,
  ]
    .filter(Boolean)
    .join(" ");
}
