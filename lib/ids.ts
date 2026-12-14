import crypto from "node:crypto";

const PICKUP_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";

export function randomToken(length = 8): string {
  return crypto
    .randomBytes(Math.ceil(length / 2))
    .toString("hex")
    .slice(0, length)
    .toUpperCase();
}

export function newOrderReference(vendorSlug: string): string {
  const slug = vendorSlug
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "")
    .slice(0, 16);
  return `NOSH-${slug}-${randomToken(8)}`.slice(0, 50);
}

export function newPickupCode(): string {
  const bytes = crypto.randomBytes(6);
  let code = "";
  for (let i = 0; i < 6; i += 1) {
    code += PICKUP_ALPHABET[bytes[i] % PICKUP_ALPHABET.length];
  }
  return code;
}

export function newPayoutReference(vendorSlug: string): string {
  const slug = vendorSlug
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "")
    .slice(0, 16);
  return `PAYOUT-${slug}-${randomToken(8)}`.slice(0, 50);
}

export function newDeliveryCode(): string {
  return crypto.randomInt(0, 10_000).toString().padStart(4, "0");
}

export function newRiderPayoutReference(riderName: string): string {
  const slug = riderName
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "")
    .slice(0, 16);
  return `RIDERPAYOUT-${slug}-${randomToken(8)}`.slice(0, 60);
}

export function newRefundReference(paymentReference: string): string {
  return `REF-${paymentReference}-${randomToken(6)}`.slice(0, 80);
}
