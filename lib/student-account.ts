import type { OrderStatus, Prisma } from "@prisma/client";
import { getDb } from "@/lib/db";
import { OPEN_ORDER_STATUSES } from "@/lib/order-status";
import { toOrderItems, type OrderItemView } from "@/lib/order-view";
import { phonesMatch } from "@/lib/phone";
import { buildReorderCart, type ReorderCart } from "@/lib/reorder";

export const MAX_STUDENT_SPOTS = 3;

export interface StudentSpotView {
  id: string;
  label: string;
  hall: string;
  detail: string;
}

export interface StudentOrderView {
  id: string;
  reference: string;
  status: OrderStatus;
  active: boolean;
  vendor: { slug: string; name: string };
  items: OrderItemView[];
  totalKobo: number;
  createdAt: string;
  paidAt: string | null;
  readyAt: string | null;
  collectedAt: string | null;
  pickupCode: string;
  ratingStars: number | null;
  pieceCount: number;
}

export interface StudentDashboard {
  student: {
    id: string;
    name: string;
    phone: string;
    email: string | null;
  };
  spots: StudentSpotView[];
  activeOrders: StudentOrderView[];
  pastOrders: StudentOrderView[];
}

type OrderForStudent = Prisma.OrderGetPayload<{
  include: { vendor: { select: { slug: true; name: true } }; rating: true };
}>;

function serializeStudentOrder(order: OrderForStudent): StudentOrderView {
  const items = toOrderItems(order.itemsJson);
  return {
    id: order.id,
    reference: order.reference,
    status: order.status,
    active: OPEN_ORDER_STATUSES.includes(order.status),
    vendor: { slug: order.vendor.slug, name: order.vendor.name },
    items,
    totalKobo: order.totalKobo,
    createdAt: order.createdAt.toISOString(),
    paidAt: order.paidAt?.toISOString() ?? null,
    readyAt: order.readyAt?.toISOString() ?? null,
    collectedAt: order.collectedAt?.toISOString() ?? null,
    pickupCode: order.pickupCode,
    ratingStars: order.rating?.stars ?? null,
    pieceCount: items.reduce((sum, item) => sum + item.quantity, 0),
  };
}

/**
 * Attach guest orders this browser remembers to a student account. A
 * reference alone is not proof of ownership: the order phone must match the
 * account, and an order already attached to someone else is never moved.
 */
export async function attachGuestOrders(
  studentId: string,
  studentPhone: string,
  references: string[]
): Promise<number> {
  const wanted = [...new Set(references.map((value) => value.trim()))].filter(
    Boolean
  );
  if (wanted.length === 0) return 0;
  const candidates = await getDb().order.findMany({
    where: {
      reference: { in: wanted },
      studentId: null,
    },
    select: { id: true, customerPhone: true },
  });
  const ids = candidates
    .filter((order) => phonesMatch(order.customerPhone, studentPhone))
    .map((order) => order.id);
  if (ids.length === 0) return 0;
  const updated = await getDb().order.updateMany({
    where: { id: { in: ids }, studentId: null },
    data: { studentId },
  });
  return updated.count;
}

export async function getStudentDashboard(
  studentId: string
): Promise<StudentDashboard | null> {
  const db = getDb();
  const [student, orders, spots] = await Promise.all([
    db.student.findUnique({
      where: { id: studentId },
      select: { id: true, name: true, phone: true, email: true },
    }),
    db.order.findMany({
      where: { studentId },
      include: {
        vendor: { select: { slug: true, name: true } },
        rating: true,
      },
      orderBy: { createdAt: "desc" },
      take: 60,
    }),
    db.studentSavedSpot.findMany({
      where: { studentId },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      select: { id: true, label: true, hall: true, detail: true },
    }),
  ]);
  if (!student) return null;

  const views = orders.map(serializeStudentOrder);
  return {
    student,
    spots,
    activeOrders: views.filter((order) => order.active),
    pastOrders: views.filter((order) => !order.active),
  };
}

export async function getStudentSpots(
  studentId: string
): Promise<StudentSpotView[]> {
  return getDb().studentSavedSpot.findMany({
    where: { studentId },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    select: { id: true, label: true, hall: true, detail: true },
  });
}

export async function getStudentOrderForReorder(
  studentId: string,
  orderId: string
): Promise<{ order: OrderForStudent; cart: ReorderCart } | null> {
  const order = await getDb().order.findFirst({
    where: { id: orderId, studentId },
    include: {
      vendor: {
        select: {
          slug: true,
          name: true,
          menuItems: {
            select: {
              id: true,
              name: true,
              priceKobo: true,
              available: true,
              modifiers: {
                select: {
                  id: true,
                  name: true,
                  priceKobo: true,
                  available: true,
                },
              },
            },
          },
        },
      },
      rating: true,
    },
  });
  if (!order) return null;
  const items = toOrderItems(order.itemsJson);
  return {
    order,
    cart: buildReorderCart(items, order.vendor.menuItems),
  };
}

export async function saveStudentSpot(
  studentId: string,
  input: { label: string; hall: string; detail: string }
): Promise<
  { ok: true; spot: StudentSpotView } | { ok: false; error: string }
> {
  const db = getDb();
  const count = await db.studentSavedSpot.count({ where: { studentId } });
  if (count >= MAX_STUDENT_SPOTS) {
    return {
      ok: false,
      error: `You can save up to ${MAX_STUDENT_SPOTS} delivery spots. Remove one first.`,
    };
  }
  const spot = await db.studentSavedSpot.create({
    data: {
      studentId,
      label: input.label.trim(),
      hall: input.hall.trim(),
      detail: input.detail.trim(),
      sortOrder: count,
    },
    select: { id: true, label: true, hall: true, detail: true },
  });
  return { ok: true, spot };
}

export async function deleteStudentSpot(
  studentId: string,
  spotId: string
): Promise<boolean> {
  const deleted = await getDb().studentSavedSpot.deleteMany({
    where: { id: spotId, studentId },
  });
  return deleted.count > 0;
}

export async function updateStudentProfile(
  studentId: string,
  input: { name?: string; email?: string | null }
): Promise<StudentDashboard["student"] | null> {
  return getDb().student.update({
    where: { id: studentId },
    data: {
      ...(input.name ? { name: input.name.trim() } : {}),
      ...(input.email !== undefined
        ? { email: input.email?.trim().toLowerCase() || null }
        : {}),
    },
    select: { id: true, name: true, phone: true, email: true },
  });
}
