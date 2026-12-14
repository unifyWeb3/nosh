import type { Metadata } from "next";
import Link from "next/link";
import { getDb } from "@/lib/db";
import {
  getFeatureDelivery,
  getFeaturePayouts,
  getFeatureSplit,
  getNovacMode,
  novacKeysPresent,
} from "@/lib/env";
import { formatNaira } from "@/lib/money";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Demo guide",
  description:
    "Demo kitchens, logins and the judge path for Nosh, campus food pre-order at OAU.",
};

interface DemoVendor {
  slug: string;
  name: string;
  location: string;
  isOpen: boolean;
  items: number;
  collected: number;
}

async function loadDemo(): Promise<{
  vendors: DemoVendor[];
  orderCount: number;
  payoutCount: number;
  error: string | null;
}> {
  try {
    const db = getDb();
    const [vendors, orderCount, payoutCount] = await Promise.all([
      db.vendor.findMany({
        orderBy: { name: "asc" },
        include: {
          menuItems: { select: { id: true } },
          orders: { where: { status: "COLLECTED" }, select: { id: true } },
        },
      }),
      db.order.count(),
      db.payout.count(),
    ]);
    return {
      vendors: vendors.map((vendor) => ({
        slug: vendor.slug,
        name: vendor.name,
        location: vendor.location,
        isOpen: vendor.isOpen,
        items: vendor.menuItems.length,
        collected: vendor.orders.length,
      })),
      orderCount,
      payoutCount,
      error: null,
    };
  } catch (error) {
    return {
      vendors: [],
      orderCount: 0,
      payoutCount: 0,
      error:
        error instanceof Error ? error.message : "The demo database is not seeded.",
    };
  }
}

const JUDGE_STEPS = [
  {
    title: "Open a kitchen and place an order",
    body: "Pick a seeded kitchen, add items, and submit the checkout form. Nosh creates the order as AWAITING_PAYMENT, the kitchen never sees it yet.",
  },
  {
    title: "Pay on Novac checkout",
    body: "With real test keys, Novac's hosted checkout opens. Complete it and you return to /o/[reference]?source=redirect, where Verify runs immediately.",
  },
  {
    title: "Watch Verify gate the kitchen",
    body: "The order becomes PAID only when Verify matches reference, amount and currency. Open the order page's payment record to see the Novac status, channel and verification time.",
  },
  {
    title: "Accept as the kitchen",
    body: "Sign in to /vendor/login with a seeded staff phone and PIN 123456. Accept, mark ready, then type the student's pickup code to collect. The console poll is 5 seconds and chimes on a new order.",
  },
  {
    title: "Let the 10-minute rule work",
    body: "A PAID order left unaccepted for 10 minutes is rejected and refunded in full. The rule runs lazily on page loads and through the optional cron endpoint.",
  },
  {
    title: "Run a settlement",
    body: "Sign in to /admin, open Settlements, and run a batch. The vendor gets the sum of COLLECTED pickup and DELIVERED subtotals, the platform fee stays. Test-mode refusals are recorded as SIMULATED.",
  },
  {
    title: "Place a delivery order",
    body: "At /v/mama-put choose Delivery, pick a campus zone, add a landmark and pay. One Novac charge covers food, platform fee and delivery fee.",
  },
  {
    title: "Take the job as a rider",
    body: "Mark the delivery ready as the kitchen. Sign in at /rider/login with the demo rider (see README), take the job, confirm pickup with the kitchen code, then complete it with the student's four-digit delivery code.",
  },
  {
    title: "Pay the rider",
    body: "In the admin Delivery tab the live board shows waiting and active deliveries. Run rider payouts to pay each rider the delivery fees for DELIVERED orders.",
  },
];

export default async function DemoPage() {
  const demo = await loadDemo();
  const mode = getNovacMode();

  return (
    <div className="shell py-10 sm:py-14">
      <div className="grid gap-10 md:grid-cols-[1.15fr_0.85fr]">
        <div>
          <p className="eyebrow">GDG OAU × Novac Builders Jam 2026</p>
          <h1 className="mt-3 max-w-2xl text-balance text-4xl leading-tight text-forest sm:text-5xl">
            Nosh demo, in the order a judge should see it.
          </h1>
          <p className="mt-4 max-w-xl text-sm leading-7 text-ink/65">
            Nosh is campus food pre-order. Students order ahead, pay through
            Novac, then collect with a six-character code or get it delivered.
            This page is the operating manual for the seeded demo, no mock
            checkout, no invented payment state.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link href="/" className="btn-primary no-underline">
              Browse the demo kitchens
            </Link>
            <Link href="/vendor" className="btn-ghost no-underline">
              Vendor console
            </Link>
            <Link href="/admin" className="btn-ghost no-underline">
              Admin console
            </Link>
          </div>
        </div>

        <aside className="card p-6">
          <p className="eyebrow">Environment right now</p>
          <dl className="mt-4 space-y-3 text-sm">
            <div className="flex items-center justify-between gap-3">
              <dt className="text-ink/50">Novac mode</dt>
              <dd>
                <span
                  className={
                    mode === "live"
                      ? "pill border-leaf/30 bg-leaf/10 text-forest"
                      : "pill border-clay/35 bg-clay/10 text-clay"
                  }
                >
                  {mode}
                </span>
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-ink/50">Novac keys</dt>
              <dd className="font-mono text-xs">
                {novacKeysPresent() ? "configured" : "not configured"}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-ink/50">Payouts</dt>
              <dd className="font-mono text-xs">
                {getFeaturePayouts() ? "enabled" : "disabled"}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-ink/50">Delivery</dt>
              <dd className="font-mono text-xs">
                {getFeatureDelivery() ? "enabled" : "disabled"}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-ink/50">Split payments</dt>
              <dd className="font-mono text-xs">
                {getFeatureSplit() ? "enabled" : "off by default"}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-ink/50">Orders in DB</dt>
              <dd className="font-mono text-xs">{demo.orderCount}</dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-ink/50">Payout batches</dt>
              <dd className="font-mono text-xs">{demo.payoutCount}</dd>
            </div>
          </dl>
          <p className="mt-4 border-t border-ink/10 pt-3 text-[11px] leading-5 text-ink/45">
            With no keys, checkout cannot start; the order is recorded as failed
            instead of pretending to be paid. Add keys to <span className="font-mono">.env.local</span> and
            restart.
          </p>
        </aside>
      </div>

      {demo.error ? (
        <div className="card mt-10 border-clay/30 bg-clay/5 p-6">
          <p className="font-semibold text-clay">The demo is not seeded</p>
          <p className="mt-2 text-sm leading-6 text-ink/65">
            Set <span className="font-mono text-xs">DATABASE_URL</span>, run{" "}
            <span className="font-mono text-xs">npm run db:push</span> and{" "}
            <span className="font-mono text-xs">npm run seed</span>. The seed is
            idempotent and creates three kitchens, fifteen menu items, campus
            delivery zones, a demo rider, past collected orders and one
            settlement batch.
          </p>
          <p className="mt-2 font-mono text-[11px] text-ink/40">{demo.error}</p>
        </div>
      ) : (
        <section className="mt-12">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="eyebrow">Seeded kitchens</p>
              <h2 className="mt-2 text-2xl text-forest sm:text-3xl">
                Sign in and order
              </h2>
            </div>
            <p className="text-xs text-ink/45">
              Seeded staff phones are listed in the README. Every account uses
              PIN <span className="font-mono">123456</span>.
            </p>
          </div>
          <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {demo.vendors.map((vendor) => (
              <div key={vendor.slug} className="card flex flex-col p-5">
                <div className="flex items-start justify-between gap-2">
                  <h3 className="text-lg text-forest">{vendor.name}</h3>
                  <span
                    className={
                      vendor.isOpen
                        ? "pill border-leaf/30 bg-leaf/10 text-forest"
                        : "pill border-ink/15 bg-ink/5 text-ink/45"
                    }
                  >
                    {vendor.isOpen ? "open" : "closed"}
                  </span>
                </div>
                <p className="mt-1 text-xs text-ink/45">{vendor.location}</p>
                <p className="mt-3 text-xs text-ink/55">
                  {vendor.items} menu items · {vendor.collected} collected orders
                </p>
                <div className="mt-4 flex flex-1 items-end gap-2">
                  <Link
                    href={`/v/${vendor.slug}`}
                    className="btn-primary btn-small no-underline"
                  >
                    Order
                  </Link>
                  <span className="rounded-lg bg-ink/5 px-2 py-1 font-mono text-[10px] text-ink/45">
                    /v/{vendor.slug}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="mt-14">
        <p className="eyebrow">Judge path</p>
        <h2 className="mt-2 text-2xl text-forest sm:text-3xl">
          The checks, in order
        </h2>
        <ol className="mt-5 grid gap-4 md:grid-cols-2">
          {JUDGE_STEPS.map((step, index) => (
            <li key={step.title} className="card p-5">
              <div className="flex gap-4">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-forest font-mono text-xs font-bold text-paper">
                  {String(index + 1).padStart(2, "0")}
                </span>
                <div>
                  <h3 className="text-base font-semibold text-forest">
                    {step.title}
                  </h3>
                  <p className="mt-1 text-xs leading-6 text-ink/60">{step.body}</p>
                </div>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section className="mt-14 grid gap-5 md:grid-cols-2">
        <div className="card p-6">
          <h2 className="text-lg text-forest">Logins and surfaces</h2>
          <div className="table-wrap mt-4">
            <table className="data-table">
              <tbody>
                <tr>
                  <td className="font-semibold">Student</td>
                  <td className="text-xs text-ink/55">
                    Order at <span className="font-mono">/v/[slug]</span> as a guest,
                    or sign in at <span className="font-mono">/me/login</span> with
                    the demo student account from the README.
                  </td>
                </tr>
                <tr>
                  <td className="font-semibold">Vendor</td>
                  <td className="text-xs text-ink/55">
                    <span className="font-mono">/vendor/login</span> · staff phone
                    + PIN <span className="font-mono">123456</span>
                  </td>
                </tr>
                <tr>
                  <td className="font-semibold">Rider</td>
                  <td className="text-xs text-ink/55">
                    <span className="font-mono">/rider/login</span> · demo rider phone
                    from the README + PIN <span className="font-mono">123456</span>
                  </td>
                </tr>
                <tr>
                  <td className="font-semibold">Admin</td>
                  <td className="text-xs text-ink/55">
                    <span className="font-mono">/admin</span> · the deployed{" "}
                    <span className="font-mono">ADMIN_PASSWORD</span>
                  </td>
                </tr>
                <tr>
                  <td className="font-semibold">Order tracking</td>
                  <td className="text-xs text-ink/55">
                    <span className="font-mono">/o/NOSH-…</span> · polls every 4s
                  </td>
                </tr>
                <tr>
                  <td className="font-semibold">Webhook</td>
                  <td className="text-xs text-ink/55">
                    <span className="font-mono">POST /api/webhooks/novac</span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <div className="card p-6">
          <h2 className="text-lg text-forest">What is real vs simulated</h2>
          <ul className="mt-4 space-y-3 text-xs leading-6 text-ink/60">
            <li>
              <strong className="text-forest">Real:</strong> order totals, the
              Verify gate, payment status transitions, pickup-code consumption,
              delivery fees, rider job assignment, delivery-code confirmation,
              refunds and payout calls to Novac when keys exist.
            </li>
            <li>
              <strong className="text-forest">Test mode:</strong> Novac refusals
              are recorded as <span className="font-mono">SIMULATED</span>, not
              as successful refunds or payouts. The UI labels them.
            </li>
            <li>
              <strong className="text-forest">Seed:</strong> the past collected
              orders and the settlement batch are demo data. They are labelled in
              the admin settlement table.
            </li>
            <li>
              <strong className="text-forest">Not built:</strong> student
              accounts, rider delivery, and multi-item rating. Nosh is pickup
              only.
            </li>
          </ul>
          <p className="mt-4 border-t border-ink/10 pt-3 text-[11px] text-ink/40">
            Platform fee today is shown in the admin settings tab and applied at
            checkout, {formatNaira(5000)} by default, admin-editable.
          </p>
        </div>
      </section>
    </div>
  );
}
