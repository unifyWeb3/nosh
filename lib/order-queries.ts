import type { Prisma } from "@prisma/client";
import { getDb } from "@/lib/db";

export const orderInclude = {
  vendor: {
    select: {
      id: true,
      slug: true,
      name: true,
      location: true,
      prepMinutes: true,
    },
  },
  payment: {
    include: {
      events: { orderBy: { createdAt: "asc" } },
      refunds: { orderBy: { createdAt: "desc" } },
    },
  },
  rating: true,
} satisfies Prisma.OrderInclude;

export async function getOrderByReference(reference: string) {
  return getDb().order.findUnique({
    where: { reference },
    include: orderInclude,
  });
}

export async function getOrderById(id: string) {
  return getDb().order.findUnique({
    where: { id },
    include: orderInclude,
  });
}
