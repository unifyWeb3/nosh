import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { OrderBuilder } from "@/components/order-builder";
import { getVendorWithMenu } from "@/lib/orders";
import { getPlatformFeeKobo } from "@/lib/settings";
import { formatMinutesOfDay, kitchenAvailability } from "@/lib/order-policy";
import { getVendorRatingStats } from "@/lib/ratings";
import { studentSession } from "@/lib/session";
import {
  getStudentOrderForReorder,
  getStudentSpots,
} from "@/lib/student-account";
import { getFeatureDelivery, getFeatureTickets } from "@/lib/env";
import { getDeliveryZonesForVendor } from "@/lib/delivery";

export const dynamic = "force-dynamic";

export async function generateMetadata(props: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await props.params;
  try {
    const vendor = await getVendorWithMenu(slug);
    const transport = vendor?.kind === "TRANSPORT";
    return {
      title: vendor
        ? transport
          ? `Tickets · ${vendor.name}`
          : vendor.name
        : "Kitchen not found",
      description: vendor
        ? transport
          ? `Buy a fixed-price ${vendor.name} ticket on Nosh and board with your ticket code.`
          : `Pre-order from ${vendor.name} on Nosh for pickup or campus delivery.`
        : undefined,
    };
  } catch {
    return { title: "Kitchen" };
  }
}

export default async function VendorPage(props: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ reorder?: string }>;
}) {
  const { slug } = await props.params;
  const { reorder: reorderId } = await props.searchParams;

  let vendor;
  try {
    vendor = await getVendorWithMenu(slug);
  } catch {
    return (
      <div className="shell py-16">
        <div className="card mx-auto max-w-xl p-8">
          <p className="eyebrow">Kitchen unavailable</p>
          <h1 className="mt-2 text-3xl text-forest">The menu cannot load</h1>
          <p className="mt-3 text-sm leading-6 text-ink/65">
            The database is not reachable. Check{" "}
            <code className="rounded bg-ink/5 px-1.5 py-0.5 font-mono text-xs">
              DATABASE_URL
            </code>{" "}
            and run the seed. See the <Link href="/demo">demo guide</Link>.
          </p>
        </div>
      </div>
    );
  }

  if (!vendor) notFound();
  if (vendor.kind === "TRANSPORT" && !getFeatureTickets()) notFound();

  const transport = vendor.kind === "TRANSPORT";
  const availability = kitchenAvailability(vendor);
  const platformFeeKobo = await getPlatformFeeKobo().catch(() => 5000);
  const ratingStats = await getVendorRatingStats(vendor.id).catch(() => ({
    average: null,
    count: 0,
  }));
  const available = vendor.menuItems.filter((item) => item.available);
  const student = await studentSession().catch((error) => {
    console.error("[vendor-page] student session lookup failed", error);
    return null;
  });
  const deliveryAvailable = getFeatureDelivery() && !transport;
  const deliveryZones = deliveryAvailable
    ? await getDeliveryZonesForVendor(vendor.id).catch((error) => {
        console.error("[vendor-page] delivery zones lookup failed", error);
        return [];
      })
    : [];
  const savedSpots = student
    ? await getStudentSpots(student.student.id).catch((error) => {
        console.error("[vendor-page] saved spots lookup failed", error);
        return [];
      })
    : [];

  let reorder:
    | { reference: string; lines: Array<{ menuItemId: string; quantity: number; modifierIds: string[] }>; notice: string | null }
    | undefined;
  if (reorderId && student) {
    const rebuilt = await getStudentOrderForReorder(
      student.student.id,
      reorderId
    ).catch((error) => {
      console.error("[vendor-page] reorder rebuild failed", error);
      return null;
    });
    if (rebuilt && rebuilt.order.vendor.slug === vendor.slug) {
      const notes: string[] = [];
      if (rebuilt.cart.dropped.length > 0) {
        notes.push(`Removed unavailable: ${rebuilt.cart.dropped.join(", ")}.`);
      }
      if (rebuilt.cart.changedOptions.length > 0) {
        notes.push(
          `Some options are no longer available: ${rebuilt.cart.changedOptions.join(", ")}.`
        );
      }
      if (rebuilt.cart.lines.length === 0) {
        notes.push("Nothing from that order is available today. Pick something else below.");
      }
      reorder = {
        reference: rebuilt.order.reference,
        lines: rebuilt.cart.lines,
        notice: notes.length > 0 ? notes.join(" ") : null,
      };
    }
  }

  return (
    <div className="shell py-10 sm:py-14">
      <Link
        href="/"
        className="text-xs font-semibold uppercase tracking-[0.14em] text-ink/45 no-underline hover:text-forest"
      >
        {transport ? "← Home" : "← All kitchens"}
      </Link>

      <div className="mt-6 flex flex-wrap items-start justify-between gap-6 border-b border-ink/10 pb-8">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-4xl text-forest sm:text-5xl">{vendor.name}</h1>
            <span
              className={
                availability.open
                  ? "pill border-leaf/30 bg-leaf/10 text-forest"
                  : "pill border-ink/15 bg-ink/5 text-ink/45"
              }
            >
              {transport
                ? availability.open
                  ? "On sale"
                  : "Paused"
                : availability.open
                  ? "Open"
                  : "Closed"}
            </span>
          </div>
          <p className="mt-2 text-sm text-ink/55">
            {transport ? (
              <>
                {vendor.location} · one-way tickets · valid until 11:58 PM
              </>
            ) : (
              <>
                {vendor.location} · about {vendor.prepMinutes} min prep
                {vendor.opensAtMinutes != null && vendor.closesAtMinutes != null
                  ? ` · ${formatMinutesOfDay(vendor.opensAtMinutes)} to ${formatMinutesOfDay(vendor.closesAtMinutes)}`
                  : ""}{" "}
                · pickup code at the counter
              </>
            )}
            {ratingStats.count > 0 && ratingStats.average !== null ? (
              <>
                {" "}·{" "}
                <span className="font-semibold text-forest">
                  ★ {ratingStats.average.toFixed(1)}
                </span>{" "}
                ({ratingStats.count} rating{ratingStats.count === 1 ? "" : "s"})
              </>
            ) : null}
          </p>
        </div>
        <div className="rounded-2xl border border-ink/10 bg-white/60 px-4 py-3 text-xs leading-5 text-ink/55">
          <p className="font-semibold text-ink/70">
            {transport
              ? "How shuttle tickets work"
              : deliveryAvailable && deliveryZones.length > 0
                ? "Pickup or delivery"
                : "How pickup works"}
          </p>
          <p className="mt-1">
            {transport
              ? "Pick a route and pay with Novac. Your ticket code is issued as soon as payment is verified. Show it once when you board. Tickets not used by the end of the day are refunded automatically."
              : deliveryAvailable && deliveryZones.length > 0
                ? "Order and pay now. The kitchen accepts it, then marks it ready. Collect with your code, or have a Nosh rider bring it to your zone."
                : "Order and pay now. The kitchen accepts it, then marks it ready. Show your six-character code, it works once."}
          </p>
        </div>
      </div>

      {!availability.open ? (
        <div className="card mt-8 border-clay/25 bg-clay/5 p-6">
          <p className="font-semibold text-clay">
            {transport ? "Ticket sales are paused" : "This kitchen is closed"}
          </p>
          <p className="mt-1 text-sm text-ink/60">
            {availability.reason} You can look at{" "}
            {transport ? "the routes" : "the menu"}, but ordering is paused until
            it reopens.
          </p>
        </div>
      ) : null}

      <OrderBuilder
        vendor={{
          slug: vendor.slug,
          name: vendor.name,
          kind: vendor.kind,
          isOpen: availability.open,
          prepMinutes: vendor.prepMinutes,
        }}
        items={vendor.menuItems.map((item) => ({
          id: item.id,
          name: item.name,
          description: item.description,
          category: item.category,
          imageUrl: item.imageUrl,
          priceKobo: item.priceKobo,
          available: item.available,
          modifiers: item.modifiers.map((mod) => ({
            id: mod.id,
            name: mod.name,
            priceKobo: mod.priceKobo,
            available: mod.available,
          })),
        }))}
        platformFeeKobo={platformFeeKobo}
        deliveryAvailable={deliveryAvailable && deliveryZones.length > 0}
        deliveryZones={deliveryZones.map((zone) => ({
          id: zone.id,
          name: zone.name,
          feeKobo: zone.feeKobo,
        }))}
        savedSpots={savedSpots}
        defaults={
          student
            ? {
                name: student.student.name,
                phone: student.student.phone,
                email: student.student.email ?? "",
              }
            : undefined
        }
        reorder={reorder}
      />
    </div>
  );
}
