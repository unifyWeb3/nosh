import type { Metadata } from "next";
import Link from "next/link";
import { expireOrderIfUncollected } from "@/lib/expiry";
import { OrderTracker } from "@/components/order-tracker";
import { autoRejectOrderIfStale } from "@/lib/auto-reject";
import { orderTimeline, serializeOrder } from "@/lib/order-view";
import { getOrderByReference } from "@/lib/order-queries";
import { getSupportWhatsApp } from "@/lib/env";
import { isCheckoutRedirectReturn, syncPaymentFromNovac } from "@/lib/payments";
import { studentSession } from "@/lib/session";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Your order",
  robots: { index: false },
};

export default async function OrderPage(props: {
  params: Promise<{ reference: string }>;
  searchParams: Promise<{ source?: string; reference?: string; status?: string }>;
}) {
  const { reference } = await props.params;
  const { source, reference: queryReference, status: queryStatus } =
    await props.searchParams;

  let order;
  try {
    order = await getOrderByReference(reference);
  } catch {
    return (
      <div className="shell py-16">
        <div className="card mx-auto max-w-xl p-8">
          <p className="eyebrow">Order unavailable</p>
          <h1 className="mt-2 text-3xl text-forest">The order cannot load</h1>
          <p className="mt-3 text-sm leading-6 text-ink/65">
            The database is not reachable yet. Check the setup in the{" "}
            <Link href="/demo">demo guide</Link>.
          </p>
        </div>
      </div>
    );
  }

  if (!order) {
    return (
      <div className="shell py-16">
        <div className="card mx-auto max-w-xl p-8">
          <p className="eyebrow">Not found</p>
          <h1 className="mt-2 text-3xl text-forest">No order here</h1>
          <p className="mt-3 text-sm leading-6 text-ink/65">
            <span className="font-mono text-xs">{reference}</span> does not match
            an order. Check the link from your receipt, or start a new order.
          </p>
          <div className="mt-6 flex gap-3">
            <Link href="/" className="btn-primary no-underline">
              Browse kitchens
            </Link>
            <Link href="/demo" className="btn-ghost no-underline">
              Demo guide
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (order.payment && order.payment.status !== "REFUNDED" && order.payment.status !== "REVERSED") {
    // Returning from checkout is the fastest confirmation path. Novac
    // appends ?reference=...&status=... to the redirectUrl, so recognise the
    // return in every form it can take (see isCheckoutRedirectReturn). The
    // webhook and the gated student poll remain independent triggers.
    if (
      isCheckoutRedirectReturn(
        { source, reference: queryReference, status: queryStatus },
        reference
      )
    ) {
      await syncPaymentFromNovac(reference, {
        source: "REDIRECT",
        force: true,
      }).catch((error) => {
        console.error("[order page] verify on redirect failed", error);
      });
      order = (await getOrderByReference(reference)) ?? order;
    }
  }

  if (order.status === "READY") {
    await expireOrderIfUncollected(order.id).catch(() => false);
    order = (await getOrderByReference(reference)) ?? order;
  }

  if (order.status === "PAID" && order.paidAt) {
    const rejected = await autoRejectOrderIfStale(order.id).catch(() => false);
    if (rejected) {
      order = (await getOrderByReference(reference)) ?? order;
    }
  }

  const view = serializeOrder(order);
  const student = await studentSession().catch(() => null);

  return (
    <div className="shell py-10 sm:py-14">
      <Link
        href="/"
        className="text-xs font-semibold uppercase tracking-[0.14em] text-ink/45 no-underline hover:text-forest"
      >
        ← Nosh
      </Link>
      <div className="mt-6">
        <OrderTracker
          initialOrder={view}
          initialTimeline={orderTimeline(view)}
          supportWhatsApp={getSupportWhatsApp()}
          studentSignedIn={Boolean(student)}
          paymentUrl={
            order.status === "AWAITING_PAYMENT"
              ? (view.payment?.redirectUrl ?? null)
              : null
          }
        />
      </div>
    </div>
  );
}
