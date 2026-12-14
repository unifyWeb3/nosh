import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { hashPin } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { collectOrderByCode } from "@/lib/order-actions";
import { clearRateLimit } from "@/lib/rate-limit";
import {
  authenticateVendorStaff,
  createVendorSession,
  deleteVendorSessionByToken,
  endVendorSessionsForStaff,
  resolveVendorSession,
  switchVendorSession,
} from "@/lib/staff-auth";
import { createTestOrder, createTestVendor, resetDb } from "./helpers";

const PHONE = "08030000001";

async function createStaff(
  vendorIds: string[],
  options: { phone?: string; pin?: string; name?: string } = {}
) {
  return getDb().vendorStaff.create({
    data: {
      name: options.name ?? "Test Staff",
      phone: options.phone ?? PHONE,
      pinHash: hashPin(options.pin ?? "123456"),
      role: "OWNER",
      links: { create: vendorIds.map((vendorId) => ({ vendorId })) },
    },
  });
}

describe("vendor staff sign in", () => {
  beforeEach(async () => {
    await resetDb();
  });

  afterEach(() => {
    clearRateLimit(`vendor-staff-login:${PHONE}`);
  });

  it("signs in with phone and PIN and creates a server session", async () => {
    const vendor = await createTestVendor();
    const staff = await createStaff([vendor.id]);
    const auth = await authenticateVendorStaff(PHONE, "123456");
    expect(auth.ok).toBe(true);
    if (!auth.ok) return;

    const { token } = await createVendorSession(auth.staffId, auth.vendorId);
    const session = await resolveVendorSession(token);
    expect(session?.staffId).toBe(staff.id);
    expect(session?.vendorId).toBe(vendor.id);
    expect(session?.kitchens.map((kitchen) => kitchen.id)).toEqual([vendor.id]);
  });

  it("sign out deletes the session row, so the cookie is useless", async () => {
    const vendor = await createTestVendor();
    await createStaff([vendor.id]);
    const auth = await authenticateVendorStaff(PHONE, "123456");
    if (!auth.ok) throw new Error("login failed");
    const { token } = await createVendorSession(auth.staffId, auth.vendorId);
    expect(await resolveVendorSession(token)).not.toBeNull();

    await deleteVendorSessionByToken(token);
    expect(await resolveVendorSession(token)).toBeNull();
    expect(await getDb().vendorSession.count()).toBe(0);
  });

  it("locks a phone after five failed PIN attempts", async () => {
    const vendor = await createTestVendor();
    await createStaff([vendor.id]);
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const result = await authenticateVendorStaff(PHONE, "000000");
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.code).toBe("BAD_PIN");
    }
    const blocked = await authenticateVendorStaff(PHONE, "123456");
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) {
      expect(blocked.code).toBe("RATE_LIMITED");
      expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
    }
  });

  it("keeps one kitchen's staff out of another kitchen", async () => {
    const mine = await createTestVendor({ name: "My Kitchen" });
    const other = await createTestVendor({ name: "Other Kitchen" });
    const staff = await createStaff([mine.id]);
    const { token } = await createVendorSession(staff.id, mine.id);
    const session = await resolveVendorSession(token);
    if (!session) throw new Error("session missing");

    expect(
      await switchVendorSession(session.sessionId, staff.id, other.id)
    ).toBe(false);
    expect((await resolveVendorSession(token))?.vendorId).toBe(mine.id);

    const otherOrder = await createTestOrder({
      vendorId: other.id,
      status: "READY",
    });
    await expect(
      collectOrderByCode(mine.id, otherOrder.order.pickupCode)
    ).rejects.toThrow(/No ready order/);
  });

  it("ends every session when a PIN is reset", async () => {
    const vendor = await createTestVendor();
    const staff = await createStaff([vendor.id]);
    await createVendorSession(staff.id, vendor.id);
    expect(await getDb().vendorSession.count()).toBe(1);
    expect(await endVendorSessionsForStaff(staff.id)).toBe(1);
    expect(await getDb().vendorSession.count()).toBe(0);
  });
});
