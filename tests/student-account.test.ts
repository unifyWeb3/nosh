import { beforeEach, describe, expect, it } from "vitest";
import { hashPin } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { createOrderWithCheckout } from "@/lib/orders";
import {
  attachGuestOrders,
  getStudentDashboard,
  getStudentOrderForReorder,
  saveStudentSpot,
} from "@/lib/student-account";
import {
  authenticateStudent,
  createStudentSession,
  deleteStudentSessionByToken,
  registerStudent,
  resolveStudentSession,
} from "@/lib/student-auth";
import { buildReorderCart } from "@/lib/reorder";
import {
  createTestOrder,
  createTestVendor,
  fakeGateway,
  resetDb,
} from "./helpers";

async function createStudent(name: string, phone: string) {
  return getDb().student.create({
    data: {
      name,
      phone,
      pinHash: hashPin("123456"),
    },
  });
}

describe("student accounts", () => {
  beforeEach(async () => {
    await resetDb();
  });

  it("keeps guest checkout working with no account", async () => {
    const vendor = await createTestVendor();
    const result = await createOrderWithCheckout(
      {
        vendorSlug: vendor.slug,
        items: [
          { menuItemId: vendor.menuItems[0].id, quantity: 1, modifierIds: [] },
        ],
        customerName: "Guest Student",
        customerPhone: "08035550001",
        customerEmail: "guest@example.com",
        pickupSlot: "ASAP",
      },
      fakeGateway()
    );
    expect(result.ok).toBe(true);
    const order = await getDb().order.findFirstOrThrow();
    expect(order.studentId).toBeNull();
    expect(order.customerPhone).toBe("08035550001");
  });

  it("attaches only guest orders on the same phone after sign in", async () => {
    const vendor = await createTestVendor();
    const mine = await createTestOrder({
      vendorId: vendor.id,
      status: "COLLECTED",
      customerPhone: "08035550002",
    });
    const other = await createTestOrder({
      vendorId: vendor.id,
      status: "COLLECTED",
      customerPhone: "08035559999",
    });
    const registered = await registerStudent({
      name: "Ada Obi",
      phone: "08035550002",
      pin: "123456",
    });
    expect(registered.ok).toBe(true);
    if (!registered.ok) return;

    const attached = await attachGuestOrders(
      registered.student.id,
      registered.student.phone,
      [mine.order.reference, other.order.reference]
    );
    expect(attached).toBe(1);

    const dashboard = await getStudentDashboard(registered.student.id);
    expect(dashboard?.pastOrders.map((order) => order.reference)).toEqual([
      mine.order.reference,
    ]);
    expect(
      await getDb().order.findUniqueOrThrow({ where: { id: other.order.id } })
    ).toMatchObject({ studentId: null });
  });

  it("never moves an order already attached to someone else", async () => {
    const vendor = await createTestVendor();
    const first = await createStudent("First Student", "08035550003");
    const second = await createStudent("Second Student", "08035550004");
    const order = await createTestOrder({
      vendorId: vendor.id,
      status: "COLLECTED",
      customerPhone: "08035550003",
      studentId: second.id,
    });
    expect(
      await attachGuestOrders(first.id, first.phone, [order.order.reference])
    ).toBe(0);
    expect(
      await getDb().order.findUniqueOrThrow({ where: { id: order.order.id } })
    ).toMatchObject({ studentId: second.id });
  });

  it("keeps each student's orders private", async () => {
    const vendor = await createTestVendor();
    const first = await createStudent("First Student", "08035550005");
    const second = await createStudent("Second Student", "08035550006");
    const active = await createTestOrder({
      vendorId: vendor.id,
      status: "PAID",
      studentId: first.id,
    });
    const past = await createTestOrder({
      vendorId: vendor.id,
      status: "COLLECTED",
      studentId: first.id,
    });
    const other = await createTestOrder({
      vendorId: vendor.id,
      status: "PAID",
      studentId: second.id,
    });

    const firstDashboard = await getStudentDashboard(first.id);
    expect(firstDashboard?.activeOrders.map((order) => order.id)).toEqual([
      active.order.id,
    ]);
    expect(firstDashboard?.pastOrders.map((order) => order.id)).toEqual([
      past.order.id,
    ]);
    expect(
      firstDashboard?.activeOrders.some((order) => order.id === other.order.id)
    ).toBe(false);

    const secondDashboard = await getStudentDashboard(second.id);
    expect(secondDashboard?.activeOrders.map((order) => order.id)).toEqual([
      other.order.id,
    ]);
    expect(
      await getStudentOrderForReorder(first.id, other.order.id)
    ).toBeNull();
  });

  it("reprices a reorder from today's menu and drops what is unavailable", async () => {
    const cart = buildReorderCart(
      [
        {
          menuItemId: "rice",
          name: "Jollof rice",
          priceKobo: 100_000,
          quantity: 2,
          modifiers: [
            { modifierId: "extra", name: "Extra chicken", priceKobo: 20_000 },
          ],
        },
        {
          menuItemId: "sold-out",
          name: "Egusi",
          priceKobo: 180_000,
          quantity: 1,
          modifiers: [],
        },
        {
          menuItemId: "gone",
          name: "Old special",
          priceKobo: 90_000,
          quantity: 1,
          modifiers: [],
        },
        {
          menuItemId: "drink",
          name: "Chapman",
          priceKobo: 50_000,
          quantity: 1,
          modifiers: [
            { modifierId: "stale-option", name: "Extra ice", priceKobo: 5_000 },
          ],
        },
      ],
      [
        {
          id: "rice",
          name: "Jollof rice",
          priceKobo: 120_000,
          available: true,
          modifiers: [
            {
              id: "extra",
              name: "Extra chicken",
              priceKobo: 30_000,
              available: true,
            },
          ],
        },
        {
          id: "sold-out",
          name: "Egusi",
          priceKobo: 180_000,
          available: false,
          modifiers: [],
        },
        {
          id: "drink",
          name: "Chapman",
          priceKobo: 55_000,
          available: true,
          modifiers: [
            {
              id: "stale-option",
              name: "Extra ice",
              priceKobo: 5_000,
              available: false,
            },
          ],
        },
      ]
    );

    expect(cart.lines).toEqual([
      { menuItemId: "rice", quantity: 2, modifierIds: ["extra"] },
      { menuItemId: "drink", quantity: 1, modifierIds: [] },
    ]);
    expect(cart.subtotalKobo).toBe(2 * 150_000 + 55_000);
    expect(cart.dropped).toEqual(["Egusi", "Old special"]);
    expect(cart.changedOptions).toEqual(["Chapman: Extra ice"]);
  });

  it("creates a server session that sign out can delete", async () => {
    const student = await createStudent("Session Student", "08035550007");
    const session = await createStudentSession(student.id);
    expect((await resolveStudentSession(session.token))?.student.id).toBe(
      student.id
    );
    await deleteStudentSessionByToken(session.token);
    expect(await resolveStudentSession(session.token)).toBeNull();
    expect(await getDb().studentSession.count()).toBe(0);
  });

  it("authenticates with phone and PIN", async () => {
    const student = await createStudent("Login Student", "08035550008");
    const good = await authenticateStudent("08035550008", "123456");
    expect(good.ok).toBe(true);
    if (good.ok) expect(good.student.id).toBe(student.id);
    const bad = await authenticateStudent("08035550008", "000000");
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.code).toBe("BAD_PIN");
  });

  it("caps saved delivery spots at three", async () => {
    const student = await createStudent("Spot Student", "08035550009");
    for (let index = 0; index < 3; index += 1) {
      const saved = await saveStudentSpot(student.id, {
        label: `Spot ${index + 1}`,
        hall: "Moremi Hall",
        detail: `Block C, Room ${index + 1}`,
      });
      expect(saved.ok).toBe(true);
    }
    const fourth = await saveStudentSpot(student.id, {
      label: "Spot 4",
      hall: "Awo Hall",
      detail: "Front desk",
    });
    expect(fourth.ok).toBe(false);
    expect(await getDb().studentSavedSpot.count()).toBe(3);
  });
});
