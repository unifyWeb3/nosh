import type { Prisma } from "@prisma/client";
import { getDb } from "@/lib/db";
import { getFeatureDelivery, getFeatureSplit, getFeatureTickets, getAppUrl } from "@/lib/env";
import { resolveDeliveryZone } from "@/lib/delivery";
import { getPlatformFeeKobo } from "@/lib/settings";
import { newDeliveryCode, newOrderReference, newPickupCode } from "@/lib/ids";
import { koboToNaira } from "@/lib/money";
import {
  isAllowedNovacCheckoutUrl,
  novacGateway,
  type InitiateCheckoutResult,
  type NovacGateway,
} from "@/lib/novac";
import { applyPaymentStatus } from "@/lib/payments";
import { kitchenAvailability } from "@/lib/order-policy";

export interface CartLineInput {
  menuItemId: string;
  quantity: number;
  modifierIds?: string[];
}

export interface OrderItemSnapshot {
  menuItemId: string;
  name: string;
  /** Unit price in kobo including selected modifiers. */
  priceKobo: number;
  basePriceKobo: number;
  quantity: number;
  modifiers: Array<{ modifierId: string; name: string; priceKobo: number }>;
}

export interface CreateOrderInput {
  vendorSlug: string;
  items: CartLineInput[];
  customerName: string;
  customerPhone: string;
  customerEmail: string;
  pickupSlot: string;
  specialInstructions?: string | null;
  collectorName?: string | null;
  idempotencyKey?: string | null;
  studentId?: string | null;
  fulfilment?: "PICKUP" | "DELIVERY";
  deliveryZoneId?: string | null;
  deliveryLandmark?: string | null;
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

  // A retried tap must resume the same order and the same hosted checkout.
  // Never create a second order (or a second Novac transaction) for it.
  if (input.idempotencyKey) {
    const existing = await db.order.findUnique({
      where: { idempotencyKey: input.idempotencyKey },
      include: { payment: true },
    });
    if (existing) {
      const redirectUrl = existing.payment?.redirectUrl ?? null;
      const alreadyPaid = existing.status !== "AWAITING_PAYMENT";
      return {
        ok: Boolean(redirectUrl) && !alreadyPaid,
        orderReference: existing.reference,
        paymentRedirectUrl: alreadyPaid ? null : redirectUrl,
        orderId: existing.id,
        error: alreadyPaid
          ? "This order already has a payment. Open the order to see its status."
          : redirectUrl
            ? null
            : "Checkout is still starting for this order. Open the order to continue.",
        splitUsed: existing.splitSettled,
        splitFellBack: false,
      };
    }
  }

  const vendor = await db.vendor.findUnique({
    where: { slug: input.vendorSlug },
    include: {
      menuItems: {
        include: {
          modifiers: { orderBy: [{ sortOrder: "asc" }, { name: "asc" }] },
        },
      },
    },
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
  const transport = vendor.kind === "TRANSPORT";
  if (transport && !getFeatureTickets()) {
    return {
      ok: false,
      orderReference: null,
      paymentRedirectUrl: null,
      orderId: null,
      error: "Ticket sales are paused right now.",
      splitUsed: false,
      splitFellBack: false,
    };
  }
  const availability = kitchenAvailability(vendor);
  if (!availability.open) {
    return {
      ok: false,
      orderReference: null,
      paymentRedirectUrl: null,
      orderId: null,
      error: `${transport ? "Ticket sales are paused" : "This kitchen is closed"} right now. ${availability.reason ?? ""}`.trim(),
      splitUsed: false,
      splitFellBack: false,
    };
  }

  const wantsDelivery = input.fulfilment === "DELIVERY";
  if (transport && wantsDelivery) {
    return {
      ok: false,
      orderReference: null,
      paymentRedirectUrl: null,
      orderId: null,
      error: "Tickets are collected at boarding, not delivered. Choose a route instead.",
      splitUsed: false,
      splitFellBack: false,
    };
  }
  if (wantsDelivery && !getFeatureDelivery()) {
    return {
      ok: false,
      orderReference: null,
      paymentRedirectUrl: null,
      orderId: null,
      error: "Delivery is not available right now. Choose pickup instead.",
      splitUsed: false,
      splitFellBack: false,
    };
  }
  let deliveryZone: Awaited<ReturnType<typeof resolveDeliveryZone>> | null = null;
  if (wantsDelivery) {
    if (!input.deliveryZoneId) {
      return {
        ok: false,
        orderReference: null,
        paymentRedirectUrl: null,
        orderId: null,
        error: "Choose a delivery zone so we can price the ride.",
        splitUsed: false,
        splitFellBack: false,
      };
    }
    try {
      deliveryZone = await resolveDeliveryZone(vendor.id, input.deliveryZoneId);
    } catch (error) {
      return {
        ok: false,
        orderReference: null,
        paymentRedirectUrl: null,
        orderId: null,
        error:
          error instanceof Error
            ? error.message
            : "That delivery zone is not available for this kitchen.",
        splitUsed: false,
        splitFellBack: false,
      };
    }
    if ((input.deliveryLandmark ?? "").trim().length < 3) {
      return {
        ok: false,
        orderReference: null,
        paymentRedirectUrl: null,
        orderId: null,
        error: "Add a landmark or hostel so the rider can find you.",
        splitUsed: false,
        splitFellBack: false,
      };
    }
  }
  const deliveryFeeKobo = wantsDelivery ? (deliveryZone?.feeKobo ?? 0) : 0;

  const menuById = new Map(vendor.menuItems.map((item) => [item.id, item]));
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
    const modifierIds = [...new Set(line.modifierIds ?? [])];
    const modifiersById = new Map(item.modifiers.map((mod) => [mod.id, mod]));
    const selectedModifiers = [];
    for (const modifierId of modifierIds) {
      const modifier = modifiersById.get(modifierId);
      if (!modifier || !modifier.available) {
        return {
          ok: false,
          orderReference: null,
          paymentRedirectUrl: null,
          orderId: null,
          error: `An option for ${item.name} is no longer available.`,
          splitUsed: false,
          splitFellBack: false,
        };
      }
      selectedModifiers.push({
        modifierId: modifier.id,
        name: modifier.name,
        priceKobo: modifier.priceKobo,
      });
    }
    const unitPriceKobo =
      item.priceKobo +
      selectedModifiers.reduce((sum, mod) => sum + mod.priceKobo, 0);
    snapshots.push({
      menuItemId: item.id,
      name: item.name,
      priceKobo: unitPriceKobo,
      basePriceKobo: item.priceKobo,
      quantity: line.quantity,
      modifiers: selectedModifiers,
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
  const totalKobo = subtotalKobo + platformFeeKobo + deliveryFeeKobo;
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
            studentId: input.studentId ?? null,
            itemsJson: snapshots as unknown as Prisma.InputJsonValue,
            subtotalKobo,
            platformFeeKobo,
            totalKobo,
            pickupCode: attemptCode,
            pickupSlot: transport ? "Today" : input.pickupSlot,
            specialInstructions: transport
              ? null
              : input.specialInstructions?.trim() || null,
            collectorName: transport
              ? null
              : input.collectorName?.trim() || null,
            fulfilment: wantsDelivery ? "DELIVERY" : "PICKUP",
            deliveryZoneId: deliveryZone?.id ?? null,
            deliveryZoneName: deliveryZone?.name ?? null,
            deliveryFeeKobo,
            deliveryLandmark: wantsDelivery
              ? input.deliveryLandmark?.trim() || null
              : null,
            deliveryCode: wantsDelivery ? newDeliveryCode() : null,
            idempotencyKey: input.idempotencyKey?.trim() || null,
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
      const target =
        typeof error === "object" && error && "meta" in error
          ? (error as { meta?: { target?: unknown } }).meta?.target
          : null;
      const idempotencyCollision = Array.isArray(target)
        ? target.includes("idempotencyKey")
        : String(target ?? "").includes("idempotencyKey");
      if (code !== "P2002" || idempotencyCollision) break;
    }
  }

  if (!created && input.idempotencyKey) {
    const raced = await db.order.findUnique({
      where: { idempotencyKey: input.idempotencyKey },
      include: { payment: true },
    });
    if (raced?.payment?.redirectUrl) {
      return {
        ok: true,
        orderReference: raced.reference,
        paymentRedirectUrl: raced.payment.redirectUrl,
        orderId: raced.id,
        error: null,
        splitUsed: raced.splitSettled,
        splitFellBack: false,
      };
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
    redirectUrl: `${getAppUrl()}/o/${created.reference}`,
    description: transport
      ? `Nosh ticket from ${vendor.name}`
      : `Nosh order from ${vendor.name}`,
    checkoutTitle: `Nosh · ${vendor.name}`,
    metadata: {
      orderReference: created.reference,
      vendorId: vendor.id,
      vendorSlug: vendor.slug,
      kind: vendor.kind,
      fulfilment: wantsDelivery ? "DELIVERY" : "PICKUP",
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

  if (
    !initiate.ok ||
    !initiate.paymentRedirectUrl ||
    !isAllowedNovacCheckoutUrl(initiate.paymentRedirectUrl)
  ) {
    await applyPaymentStatus(payment.id, "FAILED", "INIT", {
      raw: {
        error: initiate.error,
        httpStatus: initiate.httpStatus,
        keyKind: initiate.keyKind,
        unsafeRedirect: Boolean(initiate.paymentRedirectUrl) &&
          !isAllowedNovacCheckoutUrl(initiate.paymentRedirectUrl),
      },
    });
    return {
      ok: false,
      orderReference: created.reference,
      paymentRedirectUrl: null,
      orderId: created.orderId,
      error:
        initiate.paymentRedirectUrl && !isAllowedNovacCheckoutUrl(initiate.paymentRedirectUrl)
          ? "Novac returned an unsafe checkout link. Please try again."
          : initiate.error ??
            "Novac did not return a checkout link. Please try again.",
      splitUsed: false,
      splitFellBack,
    };
  }

  await db.payment.update({
    where: { id: payment.id },
    data: { redirectUrl: initiate.paymentRedirectUrl },
  });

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

export async function getVendorWithMenu(slug: string) {
  return getDb().vendor.findUnique({
    where: { slug },
    include: {
      menuItems: {
        include: {
          modifiers: { orderBy: [{ sortOrder: "asc" }, { name: "asc" }] },
        },
        orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      },
    },
  });
}
