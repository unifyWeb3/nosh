import { formatNaira } from "@/lib/money";

export type NotificationEventName =
  | "PAID"
  | "ACCEPTED"
  | "READY"
  | "REJECTED"
  | "REFUNDED"
  | "PAYMENT_FAILED"
  | "EXPIRED"
  | "PICKED_UP"
  | "DELIVERED";

export interface NotificationSnapshotItem {
  name: string;
  quantity: number;
  /** Unit price incl. modifiers, when known. */
  priceKobo?: number;
  modifiers?: Array<{ name: string; priceKobo: number }>;
}

export interface NotificationOrderSnapshot {
  reference: string;
  vendorName: string;
  customerName: string;
  pickupCode: string;
  pickupSlot: string;
  totalKobo: number;
  subtotalKobo?: number;
  platformFeeKobo?: number;
  prepMinutes?: number;
  specialInstructions?: string | null;
  collectorName?: string | null;
  fulfilment?: "PICKUP" | "DELIVERY";
  deliveryZoneName?: string | null;
  deliveryLandmark?: string | null;
  deliveryFeeKobo?: number;
  deliveryCode?: string | null;
  riderName?: string | null;
  /** True for transport tickets: ticket wording, no kitchen steps. */
  ticket?: boolean;
  items: NotificationSnapshotItem[];
  rejectionReason?: string | null;
}

export interface NotificationCopy {
  subject: string;
  text: string;
  html: string;
}

const EVENT_LABELS: Record<string, string> = {
  PAID: "paid, waiting for the kitchen to accept",
  ACCEPTED: "accepted, the kitchen is preparing it",
  READY: "ready for pickup",
  REJECTED: "could not be accepted",
  REFUNDED: "refunded",
  PAYMENT_FAILED: "payment was not confirmed",
  EXPIRED: "closed because it was not collected in time",
  PICKED_UP: "on the way with your rider",
  DELIVERED: "delivered",
};

function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] || "there";
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/** Human pickup wording. ASAP always carries the kitchen's real prep estimate. */
export function pickupLabel(
  slot: string,
  prepMinutes?: number
): string {
  const normalized = slot.trim();
  if (normalized === "ASAP") {
    return prepMinutes && prepMinutes > 0
      ? `ASAP, usually ready in about ${prepMinutes} minutes`
      : "ASAP, as soon as the kitchen can";
  }
  if (normalized === "Later today") return "Later today, at your chosen time";
  return normalized;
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

interface EventCopy {
  subject: string;
  eyebrow: string;
  headline: string;
  body: string;
  cta: string;
}

function ticketEventCopy(
  order: NotificationOrderSnapshot,
  event: NotificationEventName,
  reason: string | null,
  simulated?: boolean
): EventCopy | null {
  const name = firstName(order.customerName);
  switch (event) {
    case "PAID":
      return {
        subject: `Your ticket is ready · ${order.vendorName}`,
        eyebrow: "Ticket issued",
        headline: "Your shuttle ticket is ready",
        body: `${name}, Novac has confirmed your payment. Show the ticket code below when you board. It works once and is valid until 11:58 PM today. If it is not used by then, it is refunded in full automatically.`,
        cta: "View ticket",
      };
    case "REJECTED":
      return {
        subject: `Ticket cancelled · ${order.vendorName}`,
        eyebrow: "Ticket cancelled",
        headline: "Your ticket was not used",
        body: reason
          ? `${reason}. A refund of ${formatNaira(order.totalKobo)} has been started to your original payment method.`
          : `A refund of ${formatNaira(order.totalKobo)} has been started to your original payment method.`,
        cta: "View ticket and refund",
      };
    case "REFUNDED":
      return {
        subject: `Ticket refund processed · ${formatNaira(order.totalKobo)}`,
        eyebrow: "Refund processed",
        headline: "Your ticket refund is on its way",
        body: simulated
          ? `Amount: ${formatNaira(order.totalKobo)} (simulated in Novac test mode, no real money moved).`
          : `We've refunded ${formatNaira(order.totalKobo)} to your original payment method. Banks usually show it within a few business days.`,
        cta: "View refund details",
      };
    default:
      return null;
  }
}

function eventCopy(
  order: NotificationOrderSnapshot,
  event: NotificationEventName,
  options: { reason?: string | null; simulated?: boolean }
): EventCopy {
  const reason =
    options.reason?.trim() || order.rejectionReason?.trim() || null;
  const name = firstName(order.customerName);
  const pickup = pickupLabel(order.pickupSlot, order.prepMinutes);
  const delivery = order.fulfilment === "DELIVERY";
  const dropOff = [
    order.deliveryZoneName,
    order.deliveryLandmark,
  ]
    .filter(Boolean)
    .join(" · ");

  if (order.ticket) {
    const ticketCopy = ticketEventCopy(order, event, reason, options.simulated);
    if (ticketCopy) return ticketCopy;
  }

  switch (event) {
    case "PAID":
      return {
        subject: `Payment confirmed · ${order.vendorName}`,
        eyebrow: "Payment confirmed",
        headline: `${order.vendorName} has your order`,
        body: `${name}, Novac has confirmed your payment. The kitchen now has 10 minutes to accept, if it doesn't, you'll be refunded in full automatically. We'll email you the moment it accepts.${delivery ? " Once it is ready, a Nosh rider will bring it to you." : ""}`,
        cta: "Track your order",
      };
    case "ACCEPTED":
      return {
        subject: `Accepted · ${order.vendorName} is preparing your order`,
        eyebrow: "Kitchen accepted",
        headline: "Your food is being prepared",
        body: delivery
          ? `${order.vendorName} accepted your order. ${pickup}. Once the food is ready we'll match a rider and email you the delivery code to give at the door.`
          : `${order.vendorName} accepted your order. ${pickup}. We'll email you as soon as it's ready for pickup.`,
        cta: "Track your order",
      };
    case "READY":
      if (delivery) {
        return {
          subject: `Ready for a rider · ${order.vendorName}`,
          eyebrow: "Food is ready",
          headline: "Your food is packed and waiting for a rider",
          body: `The kitchen has finished your order${dropOff ? ` for ${dropOff}` : ""}. We're matching a nearby Nosh rider now. If no rider takes it within 15 minutes, your order page will offer to switch to pickup with the delivery fee back, or you can keep waiting.`,
          cta: "Track the rider",
        };
      }
      return {
        subject: `Ready for pickup · ${order.vendorName}`,
        eyebrow: "Ready for pickup",
        headline: "Your order is ready",
        body: `Head to ${order.vendorName} and show your pickup code at the counter. It works once, please try to collect within 30 minutes so your food stays warm.`,
        cta: "View pickup code",
      };
    case "PICKED_UP":
      return {
        subject: `Rider on the way · ${order.vendorName}`,
        eyebrow: "Rider on the way",
        headline: "Your food is on the move",
        body: `${order.riderName ? `${order.riderName} has` : "Your rider has"} picked up your order${dropOff ? ` and is heading to ${dropOff}` : ""}. Give the rider the 4-digit delivery code below when the food reaches you.`,
        cta: "View delivery code",
      };
    case "DELIVERED":
      return {
        subject: `Delivered · ${order.vendorName}`,
        eyebrow: "Delivered",
        headline: "Your order has arrived",
        body: `${name}, your order from ${order.vendorName} was delivered${dropOff ? ` to ${dropOff}` : ""}. Enjoy, and rate the kitchen when you have a moment.`,
        cta: "View order",
      };
    case "REJECTED":
      return {
        subject: `We couldn't accept your order · ${order.vendorName}`,
        eyebrow: "Order not accepted",
        headline: "Sorry, the kitchen couldn't take this order",
        body: reason
          ? `${reason}. A refund of ${formatNaira(order.totalKobo)} has been started to your original payment method.`
          : `A refund of ${formatNaira(order.totalKobo)} has been started to your original payment method.`,
        cta: "View order & refund",
      };
    case "REFUNDED":
      return {
        subject: `Refund processed · ${formatNaira(order.totalKobo)}`,
        eyebrow: "Refund processed",
        headline: "Your refund is on its way",
        body: options.simulated
          ? `Amount: ${formatNaira(order.totalKobo)} (simulated in Novac test mode, no real money moved).${reason ? `\nReason: ${reason}` : ""}`
          : `We've refunded ${formatNaira(order.totalKobo)} to your original payment method. Banks usually show it within a few business days.${reason ? `\nReason: ${reason}` : ""}`,
        cta: "View refund details",
      };
    case "EXPIRED":
      return {
        subject: `Order not collected: ${order.vendorName}`,
        eyebrow: "Order closed",
        headline: "Your order was not collected in time",
        body: `Your food was ready at ${order.vendorName} but was not picked up, so the order has closed. Food that has been sitting is not safe to keep, so this order is not refunded. Next time, collect within 30 minutes of the ready email.`,
        cta: "View order",
      };
    case "PAYMENT_FAILED":
      return {
        subject: `Payment not confirmed · ${order.reference}`,
        eyebrow: "Payment not confirmed",
        headline: "Nothing was sent to the kitchen",
        body: "Novac didn't confirm a payment for this order, so no ticket was created and nothing was charged by Nosh. You're welcome to place a fresh order whenever you're ready.",
        cta: "View order",
      };
  }
}

function modifierLine(item: NotificationSnapshotItem): string {
  if (!item.modifiers || item.modifiers.length === 0) return "";
  const parts = item.modifiers.map((mod) =>
    mod.priceKobo > 0 ? `${mod.name} (+${formatNaira(mod.priceKobo)})` : mod.name
  );
  return `   + ${parts.join(", ")}`;
}

export function buildNotificationCopy(
  order: NotificationOrderSnapshot,
  event: NotificationEventName,
  options: { appUrl: string; reason?: string | null; simulated?: boolean }
): NotificationCopy {
  const trackingUrl = `${options.appUrl.replace(/\/+$/, "")}/o/${order.reference}`;
  const copy = eventCopy(order, event, options);
  const delivery = order.fulfilment === "DELIVERY";
  const showPickupCode =
    !delivery && (event === "PAID" || event === "ACCEPTED" || event === "READY");
  const showDeliveryCode = delivery && event === "PICKED_UP" && !!order.deliveryCode;
  const subtotalKobo =
    order.subtotalKobo ??
    order.items.reduce(
      (sum, item) => sum + (item.priceKobo ?? 0) * item.quantity,
      0
    );
  const deliveryFeeKobo = delivery ? (order.deliveryFeeKobo ?? 0) : 0;
  const platformFeeKobo =
    order.platformFeeKobo ??
    Math.max(0, order.totalKobo - subtotalKobo - deliveryFeeKobo);
  const instructions = order.specialInstructions?.trim() || null;
  const pickup = pickupLabel(order.pickupSlot, order.prepMinutes);
  const fulfilmentLabel = delivery
    ? `Delivery: ${[order.deliveryZoneName, order.deliveryLandmark]
        .filter(Boolean)
        .join(" · ")}`
    : order.ticket
      ? "Valid: today until 11:58 PM"
      : `Pickup: ${pickup}`;
  const ticket = Boolean(order.ticket);

  const textLines = [
    `Hi ${firstName(order.customerName)},`,
    "",
    copy.headline.toUpperCase(),
    copy.body,
    "",
    "ORDER SUMMARY",
    `Order ${order.reference} · ${order.vendorName}`,
    ...(order.items.length > 0
      ? order.items.flatMap((item) => [
          `${item.quantity} × ${item.name}${item.priceKobo !== undefined ? `: ${formatNaira(item.priceKobo * item.quantity)}` : ""}`,
          ...(modifierLine(item) ? [modifierLine(item)] : []),
        ])
      : ["Your items"]),
    `Subtotal: ${formatNaira(subtotalKobo)}`,
    `Platform fee: ${formatNaira(platformFeeKobo)}`,
    ...(delivery ? [`Delivery fee: ${formatNaira(deliveryFeeKobo)}`] : []),
    `Total: ${formatNaira(order.totalKobo)}`,
    "",
    fulfilmentLabel,
    ...(showPickupCode
      ? [`${ticket ? "Ticket" : "Pickup"} code: ${order.pickupCode}`]
      : []),
    ...(showDeliveryCode ? [`Delivery code: ${order.deliveryCode}`] : []),
    ...(delivery && order.riderName ? [`Rider: ${order.riderName}`] : []),
    ...(!delivery && order.collectorName ? [`Collected by: ${order.collectorName}`] : []),
    ...(instructions ? [`Your note to the kitchen: “${instructions}”`] : []),
    "",
    `${copy.cta}: ${trackingUrl}`,
    "",
    "Team Nosh",
    ticket
      ? "Campus shuttle tickets on Nosh. Show your ticket code when you board."
      : "Order ahead on campus, collect with your code. No queue, no shouting over the counter.",
  ];
  const text = textLines.join("\n");

  const itemRows = order.items
    .map((item) => {
      const mods = item.modifiers ?? [];
      const modsHtml =
        mods.length > 0
          ? `<div style="color:#5b6b60;font-size:13px;margin-top:2px">+ ${mods
              .map((mod) =>
                mod.priceKobo > 0
                  ? `${escapeHtml(mod.name)} (+${formatNaira(mod.priceKobo)})`
                  : escapeHtml(mod.name)
              )
              .join(", ")}</div>`
          : "";
      const lineTotal =
        item.priceKobo !== undefined
          ? formatNaira(item.priceKobo * item.quantity)
          : "";
      return `<tr>
        <td style="padding:10px 0;border-bottom:1px solid #ece5d3;vertical-align:top">
          <div style="font-size:15px;color:#18221d"><strong>${item.quantity} ×</strong> ${escapeHtml(item.name)}</div>
          ${modsHtml}
        </td>
        <td style="padding:10px 0;border-bottom:1px solid #ece5d3;vertical-align:top;text-align:right;font-size:15px;color:#18221d;white-space:nowrap">${lineTotal}</td>
      </tr>`;
    })
    .join("");

  const codeBlock = showPickupCode
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:20px 0 4px">
        <tr><td style="background:#e7dfcd;border:1px dashed #c49b4a;border-radius:14px;padding:18px;text-align:center">
          <div style="font-size:11px;letter-spacing:2px;color:#7c6a35;font-weight:700">${ticket ? "TICKET CODE: SHOW WHEN YOU BOARD" : "PICKUP CODE: SHOW AT THE COUNTER"}</div>
          <div style="font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:34px;font-weight:800;letter-spacing:8px;color:#123e31;margin-top:6px">${escapeHtml(order.pickupCode)}</div>
        </td></tr>
      </table>`
    : showDeliveryCode
      ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:20px 0 4px">
        <tr><td style="background:#e7dfcd;border:1px dashed #c49b4a;border-radius:14px;padding:18px;text-align:center">
          <div style="font-size:11px;letter-spacing:2px;color:#7c6a35;font-weight:700">DELIVERY CODE: GIVE TO THE RIDER</div>
          <div style="font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:34px;font-weight:800;letter-spacing:8px;color:#123e31;margin-top:6px">${escapeHtml(order.deliveryCode!)}</div>
        </td></tr>
      </table>`
      : "";

  const notesBlock = instructions
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:16px 0 0">
        <tr><td style="background:#fbf6ea;border-left:4px solid #c49b4a;border-radius:8px;padding:12px 16px;color:#5c4a1e;font-size:14px;line-height:1.5">
          <strong>Your note to the kitchen:</strong> “${escapeHtml(instructions)}”
        </td></tr>
      </table>`
    : "";

  const html = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#f6f2e9;font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f6f2e9;padding:24px 12px">
    <tr><td align="center">
      <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#fffdf7;border:1px solid #e7dfcd;border-radius:20px;overflow:hidden">
        <tr><td style="background:#123e31;padding:22px 28px">
          <div style="font-size:24px;font-weight:800;color:#f6f2e9;letter-spacing:-0.5px">nosh<span style="color:#c49b4a">.</span></div>
          <div style="font-size:12px;color:#bcd2c6;margin-top:2px">Campus kitchens · OAU</div>
        </td></tr>
        <tr><td style="padding:28px">
          <div style="font-size:11px;font-weight:700;letter-spacing:2px;color:#bd5b3b;text-transform:uppercase">${escapeHtml(copy.eyebrow)}</div>
          <h1 style="font-size:24px;line-height:1.25;color:#18221d;margin:8px 0 0">${escapeHtml(copy.headline)}</h1>
          <p style="font-size:15px;line-height:1.65;color:#3d4a41;margin:12px 0 0">${escapeHtml(copy.body).replace(/\n/g, "<br>")}</p>

          <h2 style="font-size:12px;letter-spacing:1.6px;color:#7a8a7e;margin:26px 0 4px;text-transform:uppercase">Order summary · ${escapeHtml(order.vendorName)}</h2>
          <div style="font-size:13px;color:#7a8a7e;margin-bottom:6px">Order <span style="font-family:ui-monospace,Menlo,monospace">${escapeHtml(order.reference)}</span></div>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
            ${itemRows || `<tr><td style="padding:10px 0;color:#5b6b60">Your items</td></tr>`}
            <tr><td style="padding:12px 0 2px;color:#5b6b60;font-size:14px">Subtotal</td><td style="padding:12px 0 2px;text-align:right;font-size:14px;color:#18221d">${formatNaira(subtotalKobo)}</td></tr>
            <tr><td style="padding:2px 0;color:#5b6b60;font-size:14px">Platform fee</td><td style="padding:2px 0;text-align:right;font-size:14px;color:#18221d">${formatNaira(platformFeeKobo)}</td></tr>
            ${delivery ? `<tr><td style="padding:2px 0;color:#5b6b60;font-size:14px">Delivery fee</td><td style="padding:2px 0;text-align:right;font-size:14px;color:#18221d">${formatNaira(deliveryFeeKobo)}</td></tr>` : ""}
            <tr><td style="padding:10px 0 0;color:#18221d;font-size:16px;font-weight:800">Total</td><td style="padding:10px 0 0;text-align:right;font-size:16px;font-weight:800;color:#123e31">${formatNaira(order.totalKobo)}</td></tr>
          </table>

          <div style="margin-top:20px;font-size:14px;color:#3d4a41"><strong style="color:#18221d">${delivery ? "Delivery" : ticket ? "Valid" : "Pickup"}:</strong> ${escapeHtml(delivery ? [order.deliveryZoneName, order.deliveryLandmark].filter(Boolean).join(" · ") : ticket ? "today until 11:58 PM" : pickup)}</div>
          ${delivery && order.riderName ? `<div style="margin-top:8px;font-size:14px;color:#3d4a41"><strong style="color:#18221d">Rider:</strong> ${escapeHtml(order.riderName)}</div>` : ""}
          ${!delivery && order.collectorName ? `<div style="margin-top:8px;font-size:14px;color:#3d4a41"><strong style="color:#18221d">Collected by:</strong> ${escapeHtml(order.collectorName)}</div>` : ""}
          ${codeBlock}
          ${notesBlock}

          <table role="presentation" cellpadding="0" cellspacing="0" style="margin:24px 0 4px">
            <tr><td style="background:#123e31;border-radius:999px">
              <a href="${escapeHtml(trackingUrl)}" style="display:inline-block;padding:13px 26px;color:#f6f2e9;text-decoration:none;font-weight:700;font-size:15px;border-radius:999px">${escapeHtml(copy.cta)} →</a>
            </td></tr>
          </table>
          <p style="font-size:13px;color:#7a8a7e;margin:14px 0 0;line-height:1.6">If the link doesn’t work, copy this address into your browser:<br>${escapeHtml(trackingUrl)}</p>
        </td></tr>
        <tr><td style="background:#f6f2e9;padding:16px 28px;border-top:1px solid #e7dfcd">
          <p style="font-size:12px;line-height:1.6;color:#7a8a7e;margin:0">${ticket ? "You’re receiving this because you bought a ticket on Nosh. A ticket not used by the end of the day is refunded in full, automatically." : "You’re receiving this because you placed an order on Nosh. Kitchens have 10 minutes to accept a paid order, otherwise you’re refunded in full, automatically."}</p>
          <p style="font-size:12px;color:#7a8a7e;margin:6px 0 0">Team Nosh · nosh.</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;

  return { subject: copy.subject, text, html };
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
  const delivery = order.fulfilment === "DELIVERY";
  const showPickupCode =
    !delivery && ["PAID", "ACCEPTED", "READY"].includes(order.status);
  const showDeliveryCode =
    delivery && order.status === "PICKED_UP" && !!order.deliveryCode;
  return [
    `Hi ${firstName(order.customerName)}, your Nosh order from ${
      order.vendorName
    } (${order.reference}) is ${label}.`,
    showPickupCode
      ? `${order.ticket ? "Ticket" : "Pickup"} code: ${order.pickupCode}`
      : "",
    showDeliveryCode ? `Delivery code: ${order.deliveryCode}` : "",
    `Track it: ${trackingUrl}`,
  ]
    .filter(Boolean)
    .join(" ");
}
