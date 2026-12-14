import type {
  AccountVerifyResult,
  NovacGateway,
  RefundResult,
  TransferResult,
  VerifyResult,
} from "@/lib/novac";
import { getDb } from "@/lib/db";
import { hashPin } from "@/lib/auth";
import { newPickupCode, newOrderReference, randomToken } from "@/lib/ids";
import { nairaToKobo } from "@/lib/money";

export async function resetDb(): Promise<void> {
  await getDb().$executeRawUnsafe(
    `TRUNCATE TABLE "Rating", "Notification", "PaymentEvent", "Refund", "Payment", "Order", "Payout", "MenuItemModifier", "MenuItem", "StudentSession", "StudentSavedSpot", "Student", "VendorSession", "VendorStaffVendor", "VendorStaff", "Vendor", "WebhookEvent", "NovacLog", "Setting" RESTART IDENTITY CASCADE`
  );
}

export async function createTestVendor(overrides: {
  name?: string;
  slug?: string;
  pin?: string;
  isOpen?: boolean;
  withBank?: boolean;
} = {}) {
  const suffix = randomToken(5).toLowerCase();
  return getDb().vendor.create({
    data: {
      slug: overrides.slug ?? `test-vendor-${suffix}`,
      name: overrides.name ?? "Test Kitchen",
      location: "near the Faculty of Technology",
      prepMinutes: 12,
      isOpen: overrides.isOpen ?? true,
      pinHash: hashPin(overrides.pin ?? "123456"),
      payoutBankCode: overrides.withBank === false ? null : "058",
      payoutAccountNumber: overrides.withBank === false ? null : "0123456789",
      payoutAccountName: overrides.withBank === false ? null : "TEST KITCHEN",
      menuItems: {
        create: [
          { name: "Jollof rice", priceKobo: 150_000, sortOrder: 0 },
          { name: "Chapman", priceKobo: 50_000, sortOrder: 1 },
        ],
      },
    },
    include: { menuItems: true },
  });
}

export async function createTestOrder(input: {
  vendorId: string;
  status?:
    | "AWAITING_PAYMENT"
    | "PAID"
    | "ACCEPTED"
    | "READY"
    | "COLLECTED"
    | "REJECTED"
    | "REFUNDED"
    | "PAYMENT_FAILED"
    | "ABANDONED";
  paymentStatus?:
    | "INITIATED"
    | "PENDING"
    | "SUCCESSFUL"
    | "FAILED"
    | "ABANDONED"
    | "REVERSED"
    | "REFUNDED";
  paidAt?: Date | null;
  payoutId?: string | null;
  splitSettled?: boolean;
  customerName?: string;
  customerPhone?: string;
  studentId?: string | null;
}) {
  const db = getDb();
  const status = input.status ?? "AWAITING_PAYMENT";
  const paymentStatus =
    input.paymentStatus ??
    (status === "PAID" ||
    status === "ACCEPTED" ||
    status === "READY" ||
    status === "COLLECTED"
      ? "SUCCESSFUL"
      : status === "REFUNDED"
        ? "REFUNDED"
        : status === "PAYMENT_FAILED"
          ? "FAILED"
          : status === "ABANDONED"
            ? "ABANDONED"
            : "INITIATED");
  const paidAt =
    input.paidAt === undefined
      ? ["PAID", "ACCEPTED", "READY", "COLLECTED", "REFUNDED"].includes(status)
        ? new Date()
        : null
      : input.paidAt;
  const reference = newOrderReference("TEST");

  if (input.payoutId) {
    await db.payout.upsert({
      where: { id: input.payoutId },
      create: {
        id: input.payoutId,
        vendorId: input.vendorId,
        reference: `PAYOUT-OLDBATCH-${input.payoutId}`.slice(0, 60),
        bankCode: "058",
        accountNumber: "0123456789",
        accountName: "TEST KITCHEN",
        amountKobo: 0,
        narration: "Previous test batch",
        purpose: "Previous test batch",
        status: "SIMULATED",
        orderIds: [],
      },
      update: {},
    });
  }

  const order = await db.order.create({
    data: {
      vendorId: input.vendorId,
      reference,
      customerName: input.customerName ?? "Ada Obi",
      customerPhone: input.customerPhone ?? "08012345678",
      studentId: input.studentId ?? null,
      customerEmail: "ada@example.com",
      itemsJson: [
        {
          menuItemId: "seed-item",
          name: "Jollof rice",
          priceKobo: 150_000,
          quantity: 1,
        },
        {
          menuItemId: "seed-drink",
          name: "Chapman",
          priceKobo: 50_000,
          quantity: 2,
        },
      ],
      subtotalKobo: 245_000,
      platformFeeKobo: 5_000,
      totalKobo: 250_000,
      pickupCode: newPickupCode(),
      pickupSlot: "ASAP",
      status,
      paidAt,
      acceptedAt: ["ACCEPTED", "READY", "COLLECTED"].includes(status)
        ? new Date()
        : null,
      readyAt: ["READY", "COLLECTED"].includes(status) ? new Date() : null,
      collectedAt: status === "COLLECTED" ? new Date() : null,
      rejectedAt: status === "REJECTED" ? new Date() : null,
      refundedAt: status === "REFUNDED" ? new Date() : null,
      payoutId: input.payoutId ?? null,
      splitSettled: input.splitSettled ?? false,
    },
  });

  const payment = await db.payment.create({
    data: {
      orderId: order.id,
      reference,
      fullName: "Ada Obi",
      email: "ada@example.com",
      amountKobo: 250_000,
      currency: "NGN",
      status: paymentStatus,
      verifiedAt: paymentStatus === "SUCCESSFUL" || paymentStatus === "REFUNDED" ? new Date() : null,
      events: {
        create: {
          fromStatus: null,
          toStatus: "INITIATED",
          source: "INIT",
        },
      },
    },
  });

  if (paymentStatus !== "INITIATED") {
    await db.paymentEvent.create({
      data: {
        paymentId: payment.id,
        fromStatus: "INITIATED",
        toStatus: paymentStatus,
        source: "VERIFY",
      },
    });
  }

  return { order, payment };
}

export function makeVerify(overrides: Partial<VerifyResult> = {}): VerifyResult {
  return {
    ok: true,
    httpStatus: 200,
    keyKind: "secret",
    message: "Transaction details retrieved successfully",
    error: null,
    raw: { status: true },
    status: "SUCCESSFUL",
    rawStatus: "successful",
    reference: "NOSH-TEST-REFERENCE",
    amountKobo: nairaToKobo(2500),
    chargedAmountKobo: nairaToKobo(2515),
    feeKobo: nairaToKobo(15),
    currency: "NGN",
    channel: "card",
    cardLast4Digits: "4242",
    transferAccountNumber: null,
    domain: "test",
    hasPaymentEvidence: true,
    successfulWebhookReceived: false,
    ...overrides,
  };
}

export function makeRefundResult(overrides: Partial<RefundResult> = {}): RefundResult {
  return {
    ok: true,
    httpStatus: 200,
    keyKind: "secret",
    message: "Refund processed",
    error: null,
    raw: { status: "successful" },
    status: "SUCCESSFUL",
    refundReference: "REF-NOVAC-123",
    amountKobo: 250_000,
    ...overrides,
  };
}

export function makeTransferResult(overrides: Partial<TransferResult> = {}): TransferResult {
  return {
    ok: true,
    httpStatus: 200,
    keyKind: "secret",
    message: "Transfer successful",
    error: null,
    raw: { status: "successful" },
    status: "SUCCESSFUL",
    reference: "PAYOUT-REF",
    ...overrides,
  };
}

export function makeAccountResult(
  overrides: Partial<AccountVerifyResult> = {}
): AccountVerifyResult {
  return {
    ok: true,
    httpStatus: 200,
    keyKind: "secret",
    message: "Account name retrieved",
    error: null,
    raw: { success: true, data: "TEST KITCHEN" },
    accountName: "TEST KITCHEN",
    ...overrides,
  };
}

export function fakeGateway(
  overrides: Partial<NovacGateway> = {}
): NovacGateway {
  const base: NovacGateway = {
    initiateCheckout: async () => ({
      ok: true,
      httpStatus: 200,
      keyKind: "public",
      message: "ok",
      error: null,
      raw: {},
      paymentRedirectUrl: "https://checkout.novacpayment.com/abc",
      transactionReference: "NOSH-TEST-REFERENCE",
    }),
    verifyTransaction: async () => makeVerify(),
    getBanks: async () => ({
      ok: true,
      httpStatus: 200,
      keyKind: "secret",
      message: "ok",
      error: null,
      raw: {},
      banks: [{ name: "GTBank", code: "058" }],
    }),
    verifyAccount: async () => makeAccountResult(),
    initiateTransfer: async () => makeTransferResult(),
    refund: async () => makeRefundResult(),
    getRefundStatus: async () =>
      makeRefundResult({ status: "PENDING", refundReference: "NR-TEST-PENDING" }),
  };
  return { ...base, ...overrides };
}
