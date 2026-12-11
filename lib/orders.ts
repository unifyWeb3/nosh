import type { Prisma, Vendor, MenuItem } from "@prisma/client";
import { getDb } from "@/lib/db";
import { getFeatureSplit, getAppUrl } from "@/lib/env";
import { getPlatformFeeKobo } from "@/lib/settings";
import { newOrderReference, newPickupCode } from "@/lib/ids";
import { koboToNaira } from "@/lib/money";
import {
  novacGateway,
  type InitiateCheckoutResult,
  type NovacGateway,
} from "@/lib/novac";
import { applyPaymentStatus } from "@/lib/payments";

export interface CartLineInput {
  menuItemId: string;
  quantity: number;
}

export interface OrderItemSnapshot {
  menuItemId: string;
  name: string;
  priceKobo: number;
  quantity: number;
}

export interface CreateOrderInput {
  vendorSlug: string;
  items: CartLineInput[];
  customerName: string;
  customerPhone: string;
  customerEmail: string;
  pickupSlot: string;
}

export interface CreateOrderResult {
  ok: boolean;
  orderReference: string | null;
  paymentRedirectUrl: string | null;
  orderId: string | null;
  error: string | null;
  splitUsed: boolean;
  splitFellBack: boolean;
}

function splitName(fullName: string): { firstName: string; lastName: string } {
  const parts = fullName.trim().split(/\s+/);
  const firstName = parts[0] || "Nosh";
  const lastName = parts.slice(1).join(" ") || firstName;
  return { firstName, lastName };
}

async function uniquePickupCode(vendorId: string): Promise<string> {
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const code = newPickupCode();
    const exists = await getDb().order.findUnique({
      where: { vendorId_pickupCode: { vendorId, pickupCode: code } },
      select: { id: true },
    });
    if (!exists) return code;
  }
  throw new Error("Could not allocate a unique pickup code.");
}

export async function createOrderWithCheckout(
  input: CreateOrderInput,
  gateway: NovacGateway = novacGateway
): Promise<CreateOrderResult> {
  const db = getDb();
  const vendor = await db.vendor.findUnique({
    where: { slug: input.vendorSlug },
    include: { menuItems: true },
  });

  if (!vendor) {
    return {
      ok: false,
      orderReference: null,
      paymentRedirectUrl: null,
      orderId: null,
      error: "Vendor not found.",
      splitUsed: false,
      splitFellBack: false,
    };
  }
  if (!vendor.isOpen) {
    return {
      ok: false,
      orderReference: null,
      paymentRedirectUrl: null,
      orderId: null,
      error: "This kitchen is closed right now.",
      splitUsed: false,
      splitFellBack: false,
    };
  }

  const menuById = new Map<string, MenuItem>(
    vendor.menuItems.map((item) => [item.id, item])
  );
  const snapshots: OrderItemSnapshot[] = [];
  for (const line of input.items) {
    const item = menuById.get(line.menuItemId);
    if (!item) {
      return {
        ok: false,
        orderReference: null,
        paymentRedirectUrl: null,
        orderId: null,
        error: "One of the items is no longer on this menu.",
        splitUsed: false,
        splitFellBack: false,
      };
    }
    if (!item.available) {
      return {
        ok: false,
        orderReference: null,
        paymentRedirectUrl: null,
        orderId: null,
        error: `${item.name} is sold out.`,
        splitUsed: false,
        splitFellBack: false,
      };
    }
    snapshots.push({
      menuItemId: item.id,
      name: item.name,
      priceKobo: item.priceKobo,
      quantity: line.quantity,
    });
  }

  if (snapshots.length === 0) {
    return {
      ok: false,
      orderReference: null,
      paymentRedirectUrl: null,
      orderId: null,
      error: "Your cart is empty.",
      splitUsed: false,
      splitFellBack: false,
    };
  }

  const subtotalKobo = snapshots.reduce(
    (sum, item) => sum + item.priceKobo * item.quantity,
    0
  );
  const platformFeeKobo = await getPlatformFeeKobo();
  const totalKobo = subtotalKobo + platformFeeKobo;
  const reference = newOrderReference(vendor.slug);
  const pickupCode = await uniquePickupCode(vendor.id);

  let created: { orderId: string; reference: string } | null = null;
  let lastError: unknown = null;

  for (let attempt = 0; attempt < 4 && !created; attempt += 1) {
    try {
      const attemptReference =
        attempt === 0 ? reference : newOrderReference(vendor.slug);
      const attemptCode = attempt === 0 ? pickupCode : await uniquePickupCode(vendor.id);
      const result = await db.$transaction(async (tx) => {
        const order = await tx.order.create({
          data: {
            vendorId: vendor.id,
            reference: attemptReference,
            customerName: input.customerName,
            customerPhone: input.customerPhone,
            customerEmail: input.customerEmail.toLowerCase(),
            itemsJson: snapshots as unknown as Prisma.InputJsonValue,
            subtotalKobo,
            platformFeeKobo,
            totalKobo,
            pickupCode: attemptCode,
            pickupSlot: input.pickupSlot,
            status: "AWAITING_PAYMENT",
          },
        });
        const payment = await tx.payment.create({
          data: {
            orderId: order.id,
            reference: attemptReference,
            fullName: input.customerName,
            email: input.customerEmail.toLowerCase(),
            amountKobo: totalKobo,
            currency: "NGN",
            method: "CHECKOUT",
            status: "INITIATED",
          },
        });
        await tx.paymentEvent.create({
          data: {
            paymentId: payment.id,
            fromStatus: null,
            toStatus: "INITIATED",
            source: "INIT",
            raw: { source: "order-created" },
          },
        });
        return { orderId: order.id, reference: order.reference };
      });
      created = result;
    } catch (error) {
      lastError = error;
      // Unique collision on reference/pickup code: retry with fresh values.
      const code =
        typeof error === "object" && error && "code" in error
          ? (error as { code?: string }).code
          : null;
      if (code !== "P2002") break;
    }
  }

  if (!created) {
    console.error("[orders] could not create order", lastError);
    return {
      ok: false,
      orderReference: null,
      paymentRedirectUrl: null,
      orderId: null,
      error: "Could not create the order. Please try again.",
      splitUsed: false,
      splitFellBack: false,
    };
  }

  const payment = await db.payment.findUniqueOrThrow({
    where: { reference: created.reference },
  });

  const names = splitName(input.customerName);
  const splitEnabled = getFeatureSplit() && Boolean(vendor.splitReferenceCode);
  const baseInitiate = {
    reference: created.reference,
    amountKobo: totalKobo,
    email: input.customerEmail.toLowerCase(),
    firstName: names.firstName,
    lastName: names.lastName,
    phoneNumber: input.customerPhone,
    redirectUrl: `${getAppUrl()}/o/${created.reference}?source=redirect`,
    description: `Nosh order from ${vendor.name}`,
    checkoutTitle: `Nosh · ${vendor.name}`,
    metadata: {
      orderReference: created.reference,
      vendorId: vendor.id,
      vendorSlug: vendor.slug,
    },
  };

  let initiate: InitiateCheckoutResult;
  let splitFellBack = false;
  let splitUsed = false;

  if (splitEnabled && vendor.splitReferenceCode) {
    initiate = await gateway.initiateCheckout({
      ...baseInitiate,
      split: {
        referenceCode: vendor.splitReferenceCode,
        type: "flat",
        // Split values are sent in naira, like every other Novac amount.
        value: koboToNaira(subtotalKobo),
      },
    });
    if (initiate.ok) {
      splitUsed = true;
    } else {
      // Split setup is optional. Retry the same reference without it so the
      // order can still be paid and settled later through daily payouts.
      splitFellBack = true;
      initiate = await gateway.initiateCheckout(baseInitiate);
    }
  } else {
    initiate = await gateway.initiateCheckout(baseInitiate);
  }

  if (!initiate.ok || !initiate.paymentRedirectUrl) {
    await applyPaymentStatus(payment.id, "FAILED", "INIT", {
      raw: {
        error: initiate.error,
        httpStatus: initiate.httpStatus,
        keyKind: initiate.keyKind,
      },
    });
    return {
      ok: false,
      orderReference: created.reference,
      paymentRedirectUrl: null,
      orderId: created.orderId,
      error:
        initiate.error ??
        "Novac did not return a checkout link. Please try again.",
      splitUsed: false,
      splitFellBack,
    };
  }

  if (splitUsed) {
    await db.order.update({
      where: { id: created.orderId },
      data: { splitSettled: true },
    });
  }

  return {
    ok: true,
    orderReference: created.reference,
    paymentRedirectUrl: initiate.paymentRedirectUrl,
    orderId: created.orderId,
    error: null,
    splitUsed,
    splitFellBack,
  };
}

export async function getVendorWithMenu(slug: string): Promise<
  | (Vendor & { menuItems: MenuItem[] })
  | null
> {
  return getDb().vendor.findUnique({
    where: { slug },
    include: {
      menuItems: { orderBy: [{ sortOrder: "asc" }, { name: "asc" }] },
    },
  });
}
