import type { PayoutStatus } from "@prisma/client";
import { getDb } from "@/lib/db";
import { getFeaturePayouts, getNovacMode } from "@/lib/env";
import { newPayoutReference, newRiderPayoutReference } from "@/lib/ids";
import {
  novacGateway,
  type NovacGateway,
  type AccountVerifyResult,
  type TransferResult,
} from "@/lib/novac";

export interface VendorPayoutResult {
  vendorId: string;
  vendorName: string;
  orderCount: number;
  amountKobo: number;
  payoutId: string | null;
  status: PayoutStatus | null;
  simulated: boolean;
  error: string | null;
}

export interface RunPayoutsResult {
  ok: boolean;
  disabled?: boolean;
  results: VendorPayoutResult[];
  totalKobo: number;
}

/**
 * Sum COLLECTED, DELIVERED and EXPIRED (kitchen made it, student never came)
 * orders that are not yet in a payout, run a bank name check,
 * then transfer the vendor share (subtotal only; the platform fee stays).
 */
export async function runPayouts(options: {
  gateway?: NovacGateway;
  now?: Date;
  enabled?: boolean;
  vendorId?: string;
} = {}): Promise<RunPayoutsResult> {
  const enabled = options.enabled ?? getFeaturePayouts();
  if (!enabled) {
    return {
      ok: false,
      disabled: true,
      results: [],
      totalKobo: 0,
    };
  }

  const gateway = options.gateway ?? novacGateway;
  const now = options.now ?? new Date();
  const testMode = getNovacMode() === "test";
  const db = getDb();

  const vendors = await db.vendor.findMany({
    where: options.vendorId ? { id: options.vendorId } : undefined,
    orderBy: { name: "asc" },
  });

  const results: VendorPayoutResult[] = [];

  for (const vendor of vendors) {
    if (!vendor.payoutBankCode || !vendor.payoutAccountNumber) {
      results.push({
        vendorId: vendor.id,
        vendorName: vendor.name,
        orderCount: 0,
        amountKobo: 0,
        payoutId: null,
        status: null,
        simulated: false,
        error: "Vendor has no payout bank details.",
      });
      continue;
    }

    const prepared = await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Vendor" WHERE id = ${vendor.id} FOR UPDATE`;
      const orders = await tx.order.findMany({
        where: {
          vendorId: vendor.id,
          status: { in: ["COLLECTED", "EXPIRED", "DELIVERED"] },
          payoutId: null,
          splitSettled: false,
        },
        orderBy: { updatedAt: "asc" },
      });
      if (orders.length === 0) {
        return { payoutId: null, amountKobo: 0, orderCount: 0, orderIds: [] as string[] };
      }

      const amountKobo = orders.reduce((sum, order) => sum + order.subtotalKobo, 0);
      const orderIds = orders.map((order) => order.id);
      const payout = await tx.payout.create({
        data: {
          vendorId: vendor.id,
          reference: newPayoutReference(vendor.slug),
          bankCode: vendor.payoutBankCode!,
          accountNumber: vendor.payoutAccountNumber!,
          accountName: vendor.payoutAccountName ?? "Pending name check",
          amountKobo,
          narration: `Nosh payout to ${vendor.name} (${orders.length} orders)`,
          purpose: `Daily settlement: ${orders.length} collected order${orders.length === 1 ? "" : "s"}`,
          status: "PENDING",
          orderIds,
        },
      });
      await tx.order.updateMany({
        where: { id: { in: orderIds } },
        data: { payoutId: payout.id },
      });
      return {
        payoutId: payout.id,
        amountKobo,
        orderCount: orders.length,
        orderIds,
      };
    });

    if (!prepared.payoutId || prepared.amountKobo <= 0) {
      results.push({
        vendorId: vendor.id,
        vendorName: vendor.name,
        orderCount: 0,
        amountKobo: 0,
        payoutId: null,
        status: null,
        simulated: false,
        error: null,
      });
      continue;
    }

    let account: AccountVerifyResult;
    try {
      account = await gateway.verifyAccount({
        bankCode: vendor.payoutBankCode,
        accountNumber: vendor.payoutAccountNumber,
        currency: "NGN",
      });
    } catch (error) {
      account = {
        ok: false,
        httpStatus: null,
        keyKind: null,
        message: null,
        error: error instanceof Error ? error.message : "Name check failed.",
        raw: null,
        accountName: null,
      };
    }

    if (!account.ok || !account.accountName) {
      const failure =
        account.error ?? account.message ?? "Bank name check did not return a name.";
      if (testMode) {
        await db.payout.update({
          where: { id: prepared.payoutId },
          data: {
            status: "SIMULATED",
            accountName: vendor.payoutAccountName ?? "SIMULATED RECIPIENT",
            failureReason: `${failure} (simulated in test mode)`,
            completedAt: now,
          },
        });
        results.push({
          vendorId: vendor.id,
          vendorName: vendor.name,
          orderCount: prepared.orderCount,
          amountKobo: prepared.amountKobo,
          payoutId: prepared.payoutId,
          status: "SIMULATED",
          simulated: true,
          error: null,
        });
      } else {
        await failPayout(prepared.payoutId, failure);
        results.push({
          vendorId: vendor.id,
          vendorName: vendor.name,
          orderCount: prepared.orderCount,
          amountKobo: prepared.amountKobo,
          payoutId: prepared.payoutId,
          status: "FAILED",
          simulated: false,
          error: failure,
        });
      }
      continue;
    }

    const accountName = account.accountName;
    await db.payout.update({
      where: { id: prepared.payoutId },
      data: { accountName },
    });

    let transfer: TransferResult;
    try {
      transfer = await gateway.initiateTransfer({
        reference: (
          await db.payout.findUniqueOrThrow({ where: { id: prepared.payoutId } })
        ).reference,
        amountKobo: prepared.amountKobo,
        bankCode: vendor.payoutBankCode,
        accountNumber: vendor.payoutAccountNumber,
        accountName,
        narration: `Nosh payout to ${vendor.name}`,
      });
    } catch (error) {
      transfer = {
        ok: false,
        status: null,
        reference: null,
        error: error instanceof Error ? error.message : "Transfer failed.",
        httpStatus: null,
        keyKind: null,
        message: null,
        raw: null,
      };
    }

    if (transfer.ok && transfer.status === "SUCCESSFUL") {
      await db.payout.update({
        where: { id: prepared.payoutId },
        data: { status: "SUCCESSFUL", completedAt: now },
      });
      results.push({
        vendorId: vendor.id,
        vendorName: vendor.name,
        orderCount: prepared.orderCount,
        amountKobo: prepared.amountKobo,
        payoutId: prepared.payoutId,
        status: "SUCCESSFUL",
        simulated: false,
        error: null,
      });
      continue;
    }

    if (transfer.ok && (transfer.status === "PENDING" || transfer.status === null)) {
      results.push({
        vendorId: vendor.id,
        vendorName: vendor.name,
        orderCount: prepared.orderCount,
        amountKobo: prepared.amountKobo,
        payoutId: prepared.payoutId,
        status: "PENDING",
        simulated: false,
        error: null,
      });
      continue;
    }

    const failure =
      transfer.error ??
      (transfer.status === "FAILED"
        ? "Novac refused the transfer."
        : "Novac did not confirm the transfer.");

    if (testMode) {
      await db.payout.update({
        where: { id: prepared.payoutId },
        data: {
          status: "SIMULATED",
          failureReason: `${failure} (simulated in test mode)`,
          completedAt: now,
        },
      });
      results.push({
        vendorId: vendor.id,
        vendorName: vendor.name,
        orderCount: prepared.orderCount,
        amountKobo: prepared.amountKobo,
        payoutId: prepared.payoutId,
        status: "SIMULATED",
        simulated: true,
        error: null,
      });
    } else {
      await failPayout(prepared.payoutId, failure);
      results.push({
        vendorId: vendor.id,
        vendorName: vendor.name,
        orderCount: prepared.orderCount,
        amountKobo: prepared.amountKobo,
        payoutId: prepared.payoutId,
        status: "FAILED",
        simulated: false,
        error: failure,
      });
    }
  }

  return {
    ok: true,
    results,
    totalKobo: results.reduce((sum, result) => sum + result.amountKobo, 0),
  };
}

async function failPayout(payoutId: string, failureReason: string): Promise<void> {
  const db = getDb();
  await db.$transaction([
    db.order.updateMany({
      where: { payoutId },
      data: { payoutId: null },
    }),
    db.payout.update({
      where: { id: payoutId },
      data: {
        status: "FAILED",
        failureReason,
        completedAt: new Date(),
      },
    }),
  ]);
}


export interface RiderPayoutResult {
  riderId: string;
  riderName: string;
  orderCount: number;
  amountKobo: number;
  payoutId: string | null;
  status: PayoutStatus | null;
  simulated: boolean;
  error: string | null;
}

export interface RunRiderPayoutsResult {
  ok: boolean;
  disabled?: boolean;
  results: RiderPayoutResult[];
  totalKobo: number;
}

/**
 * Rider pay is the delivery fee on each DELIVERED order, settled separately
 * from the kitchen payout. Same bank name check and test-mode simulation as
 * the vendor batch.
 */
export async function runRiderPayouts(options: {
  gateway?: NovacGateway;
  now?: Date;
  enabled?: boolean;
  riderId?: string;
} = {}): Promise<RunRiderPayoutsResult> {
  const enabled = options.enabled ?? getFeaturePayouts();
  if (!enabled) {
    return { ok: false, disabled: true, results: [], totalKobo: 0 };
  }

  const gateway = options.gateway ?? novacGateway;
  const now = options.now ?? new Date();
  const testMode = getNovacMode() === "test";
  const db = getDb();

  const riders = await db.rider.findMany({
    where: options.riderId ? { id: options.riderId } : undefined,
    orderBy: { name: "asc" },
  });

  const results: RiderPayoutResult[] = [];

  for (const rider of riders) {
    if (!rider.bankCode || !rider.accountNumber) {
      results.push({
        riderId: rider.id,
        riderName: rider.name,
        orderCount: 0,
        amountKobo: 0,
        payoutId: null,
        status: null,
        simulated: false,
        error: "Rider has no payout bank details.",
      });
      continue;
    }

    const prepared = await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Rider" WHERE id = ${rider.id} FOR UPDATE`;
      const orders = await tx.order.findMany({
        where: {
          riderId: rider.id,
          status: "DELIVERED",
          riderPayoutId: null,
          deliveryFeeKobo: { gt: 0 },
        },
        orderBy: { deliveredAt: "asc" },
      });
      if (orders.length === 0) {
        return { payoutId: null, amountKobo: 0, orderCount: 0 };
      }
      const amountKobo = orders.reduce(
        (sum, order) => sum + order.deliveryFeeKobo,
        0
      );
      const orderIds = orders.map((order) => order.id);
      const payout = await tx.riderPayout.create({
        data: {
          riderId: rider.id,
          reference: newRiderPayoutReference(rider.name),
          bankCode: rider.bankCode!,
          accountNumber: rider.accountNumber!,
          accountName: rider.accountName ?? "Pending name check",
          amountKobo,
          narration: `Nosh rider payout to ${rider.name} (${orders.length} deliveries)`,
          purpose: `Rider settlement: ${orders.length} deliver${orders.length === 1 ? "y" : "ies"}`,
          status: "PENDING",
          orderIds,
        },
      });
      await tx.order.updateMany({
        where: { id: { in: orderIds } },
        data: { riderPayoutId: payout.id },
      });
      return {
        payoutId: payout.id,
        amountKobo,
        orderCount: orders.length,
      };
    });

    if (!prepared.payoutId || prepared.amountKobo <= 0) {
      results.push({
        riderId: rider.id,
        riderName: rider.name,
        orderCount: 0,
        amountKobo: 0,
        payoutId: null,
        status: null,
        simulated: false,
        error: null,
      });
      continue;
    }

    let account: AccountVerifyResult;
    try {
      account = await gateway.verifyAccount({
        bankCode: rider.bankCode,
        accountNumber: rider.accountNumber,
        currency: "NGN",
      });
    } catch (error) {
      account = {
        ok: false,
        httpStatus: null,
        keyKind: null,
        message: null,
        error: error instanceof Error ? error.message : "Name check failed.",
        raw: null,
        accountName: null,
      };
    }

    if (!account.ok || !account.accountName) {
      const failure =
        account.error ?? account.message ?? "Bank name check did not return a name.";
      if (testMode) {
        await db.riderPayout.update({
          where: { id: prepared.payoutId },
          data: {
            status: "SIMULATED",
            accountName: rider.accountName ?? "SIMULATED RECIPIENT",
            failureReason: `${failure} (simulated in test mode)`,
            completedAt: now,
          },
        });
        results.push({
          riderId: rider.id,
          riderName: rider.name,
          orderCount: prepared.orderCount,
          amountKobo: prepared.amountKobo,
          payoutId: prepared.payoutId,
          status: "SIMULATED",
          simulated: true,
          error: null,
        });
      } else {
        await failRiderPayout(prepared.payoutId, failure);
        results.push({
          riderId: rider.id,
          riderName: rider.name,
          orderCount: prepared.orderCount,
          amountKobo: prepared.amountKobo,
          payoutId: prepared.payoutId,
          status: "FAILED",
          simulated: false,
          error: failure,
        });
      }
      continue;
    }

    const accountName = account.accountName;
    await db.riderPayout.update({
      where: { id: prepared.payoutId },
      data: { accountName },
    });

    const payout = await db.riderPayout.findUniqueOrThrow({
      where: { id: prepared.payoutId },
    });

    let transfer: TransferResult;
    try {
      transfer = await gateway.initiateTransfer({
        reference: payout.reference,
        amountKobo: prepared.amountKobo,
        bankCode: rider.bankCode,
        accountNumber: rider.accountNumber,
        accountName,
        narration: `Nosh rider payout to ${rider.name}`,
      });
    } catch (error) {
      transfer = {
        ok: false,
        status: null,
        reference: null,
        error: error instanceof Error ? error.message : "Transfer failed.",
        httpStatus: null,
        keyKind: null,
        message: null,
        raw: null,
      };
    }

    if (transfer.ok && transfer.status === "SUCCESSFUL") {
      await db.riderPayout.update({
        where: { id: prepared.payoutId },
        data: { status: "SUCCESSFUL", completedAt: now },
      });
      results.push({
        riderId: rider.id,
        riderName: rider.name,
        orderCount: prepared.orderCount,
        amountKobo: prepared.amountKobo,
        payoutId: prepared.payoutId,
        status: "SUCCESSFUL",
        simulated: false,
        error: null,
      });
      continue;
    }

    if (transfer.ok && (transfer.status === "PENDING" || transfer.status === null)) {
      results.push({
        riderId: rider.id,
        riderName: rider.name,
        orderCount: prepared.orderCount,
        amountKobo: prepared.amountKobo,
        payoutId: prepared.payoutId,
        status: "PENDING",
        simulated: false,
        error: null,
      });
      continue;
    }

    const failure =
      transfer.error ??
      (transfer.status === "FAILED"
        ? "Novac refused the transfer."
        : "Novac did not confirm the transfer.");

    if (testMode) {
      await db.riderPayout.update({
        where: { id: prepared.payoutId },
        data: {
          status: "SIMULATED",
          failureReason: `${failure} (simulated in test mode)`,
          completedAt: now,
        },
      });
      results.push({
        riderId: rider.id,
        riderName: rider.name,
        orderCount: prepared.orderCount,
        amountKobo: prepared.amountKobo,
        payoutId: prepared.payoutId,
        status: "SIMULATED",
        simulated: true,
        error: null,
      });
    } else {
      await failRiderPayout(prepared.payoutId, failure);
      results.push({
        riderId: rider.id,
        riderName: rider.name,
        orderCount: prepared.orderCount,
        amountKobo: prepared.amountKobo,
        payoutId: prepared.payoutId,
        status: "FAILED",
        simulated: false,
        error: failure,
      });
    }
  }

  return {
    ok: true,
    results,
    totalKobo: results.reduce((sum, result) => sum + result.amountKobo, 0),
  };
}

async function failRiderPayout(
  payoutId: string,
  failureReason: string
): Promise<void> {
  const db = getDb();
  await db.$transaction([
    db.order.updateMany({
      where: { riderPayoutId: payoutId },
      data: { riderPayoutId: null },
    }),
    db.riderPayout.update({
      where: { id: payoutId },
      data: { status: "FAILED", failureReason, completedAt: new Date() },
    }),
  ]);
}
