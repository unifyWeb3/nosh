import { ApiError } from "@/lib/api";
import { getDb } from "@/lib/db";

/**
 * Students rate an order after collection or delivery. The unguessable order reference is
 * the capability (same as the tracking page itself); until student accounts
 * exist there is no stronger identity to check against. One rating per order.
 */
export async function rateCollectedOrder(
  reference: string,
  input: { stars: number; comment?: string | null }
) {
  const order = await getDb().order.findUnique({
    where: { reference },
    select: { id: true, status: true },
  });
  if (!order) throw new ApiError(404, "Order not found.", "NOT_FOUND");
  if (order.status !== "COLLECTED" && order.status !== "DELIVERED") {
    throw new ApiError(
      409,
      "You can rate this order once it has been collected or delivered.",
      "INVALID_STATE"
    );
  }

  const rating = await getDb().rating.upsert({
    where: { orderId: order.id },
    create: {
      orderId: order.id,
      stars: input.stars,
      comment: input.comment?.trim() || null,
    },
    update: {
      stars: input.stars,
      comment: input.comment?.trim() || null,
    },
  });

  return {
    reference,
    stars: rating.stars,
    comment: rating.comment,
    createdAt: rating.createdAt.toISOString(),
  };
}

export async function getVendorRatingStats(vendorId: string) {
  const aggregate = await getDb().rating.aggregate({
    where: { order: { vendorId } },
    _avg: { stars: true },
    _count: { _all: true },
  });
  return {
    average: aggregate._avg.stars ? Math.round(aggregate._avg.stars * 10) / 10 : null,
    count: aggregate._count._all,
  };
}
