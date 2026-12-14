import Link from "next/link";
import { MyOrders } from "@/components/my-orders";
import { getDb } from "@/lib/db";
import { kitchenAvailability } from "@/lib/order-policy";
import { formatNaira } from "@/lib/money";
import { formatTimeLagos } from "@/lib/time";

export const dynamic = "force-dynamic";

interface VendorCard {
  id: string;
  slug: string;
  name: string;
  location: string;
  isOpen: boolean;
  opensAtMinutes: number | null;
  closesAtMinutes: number | null;
  prepMinutes: number;
  menuItems: Array<{
    id: string;
    name: string;
    category: string;
    imageUrl: string | null;
    priceKobo: number;
    available: boolean;
  }>;
}

async function loadVendors(): Promise<{ vendors: VendorCard[]; error: string | null }> {
  try {
    const vendors = await getDb().vendor.findMany({
      orderBy: [{ isOpen: "desc" }, { name: "asc" }],
      include: {
        menuItems: {
          where: { available: true },
          orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
          take: 4,
        },
      },
    });
    return { vendors, error: null };
  } catch (error) {
    return {
      vendors: [],
      error:
        error instanceof Error
          ? error.message
          : "The database is not reachable yet.",
    };
  }
}

export default async function HomePage() {
  const { vendors, error } = await loadVendors();
  const openCount = vendors.filter((vendor) => kitchenAvailability(vendor).open).length;

  return (
    <div>
      <section className="shell grid gap-12 pb-16 pt-14 md:grid-cols-[1.1fr_0.9fr] md:items-center md:pt-20">
        <div>
          <p className="eyebrow flex items-center gap-2">
            <span className="h-1.5 w-1.5 rounded-full bg-leaf live-dot" />
            Campus kitchens · OAU · {formatTimeLagos(new Date())}
          </p>
          <h1 className="mt-4 max-w-xl text-balance text-5xl leading-[1.02] text-forest sm:text-6xl">
            Skip the queue.
            <br />
            Eat <em className="italic text-clay">on time.</em>
          </h1>
          <p className="mt-5 max-w-lg text-base leading-7 text-ink/70">
            Nosh lets you order from the kitchens around campus before the rush.
            Pay with Novac, watch the kitchen accept it, and pick up with a
            six-character code, no shouting over the counter.
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <a href="#kitchens" className="btn-primary no-underline">
              Find a kitchen
            </a>
            <Link href="/demo" className="btn-ghost no-underline">
              See the demo
            </Link>
          </div>
          <dl className="mt-10 grid max-w-md grid-cols-3 gap-4 border-t border-ink/10 pt-5">
            <div>
              <dt className="text-[10px] font-semibold uppercase tracking-[0.14em] text-ink/45">
                Kitchens
              </dt>
              <dd className="mt-1 font-display text-2xl text-forest">
                {vendors.length}
              </dd>
            </div>
            <div>
              <dt className="text-[10px] font-semibold uppercase tracking-[0.14em] text-ink/45">
                Open now
              </dt>
              <dd className="mt-1 font-display text-2xl text-forest">
                {openCount}
              </dd>
            </div>
            <div>
              <dt className="text-[10px] font-semibold uppercase tracking-[0.14em] text-ink/45">
                Pickup hold
              </dt>
              <dd className="mt-1 font-display text-2xl text-forest">10m</dd>
            </div>
          </dl>
        </div>

        <div className="relative mx-auto w-full max-w-sm">
          <div className="absolute -left-3 top-6 h-24 w-24 rounded-full bg-gold/20 blur-2xl" />
          <div className="absolute -right-2 bottom-10 h-32 w-32 rounded-full bg-leaf/15 blur-2xl" />
          <div className="ticket relative rotate-[1.5deg] p-6 shadow-card">
            <div className="flex items-start justify-between">
              <div>
                <p className="eyebrow">Pickup ticket</p>
                <p className="mt-2 font-display text-2xl text-forest">
                  Mama Put Kitchen
                </p>
                <p className="text-xs text-ink/50">Faculty of Technology</p>
              </div>
              <span className="pill border-leaf/30 bg-leaf/10 text-forest">
                Paid
              </span>
            </div>
            <div className="mt-6 space-y-2 border-y border-dashed border-ink/15 py-4 text-sm">
              <div className="flex justify-between">
                <span>Jollof rice & chicken</span>
                <span className="font-mono">₦2,300</span>
              </div>
              <div className="flex justify-between">
                <span>Chapman</span>
                <span className="font-mono">₦700</span>
              </div>
              <div className="flex justify-between text-ink/50">
                <span>Platform fee</span>
                <span className="font-mono">₦50</span>
              </div>
            </div>
            <div className="mt-5 flex items-end justify-between">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-ink/45">
                  Pickup code
                </p>
                <p className="mt-1 font-mono text-3xl font-bold tracking-[0.28em] text-clay">
                  7KD9AM
                </p>
              </div>
              <div className="text-right text-xs text-ink/50">
                <p>Ready 12:35</p>
                <p className="mt-1">1 min walk</p>
              </div>
            </div>
          </div>
          <p className="mt-5 text-center text-xs text-ink/45">
            A real Nosh order looks like this. Payment is verified before the
            kitchen ever sees it.
          </p>
        </div>
      </section>

      <MyOrders />

      <section id="kitchens" className="shell scroll-mt-20">
        <div className="flex flex-wrap items-end justify-between gap-4 border-t border-ink/10 pt-10">
          <div>
            <p className="eyebrow">Today on campus</p>
            <h2 className="mt-2 text-3xl text-forest sm:text-4xl">
              Pick your kitchen
            </h2>
          </div>
          <p className="max-w-xs text-sm leading-6 text-ink/55">
            Menus update as kitchens run out. A closed kitchen stays visible so
            you know it is not a bug.
          </p>
        </div>

        {error ? (
          <div className="card mt-8 border-clay/30 bg-clay/5 p-6">
            <p className="font-semibold text-clay">Database not connected</p>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-ink/65">
              The app is running, but it cannot read kitchens yet. Set{" "}
              <code className="rounded bg-ink/5 px-1.5 py-0.5 font-mono text-xs">
                DATABASE_URL
              </code>
              , run{" "}
              <code className="rounded bg-ink/5 px-1.5 py-0.5 font-mono text-xs">
                npm run db:push
              </code>{" "}
              then{" "}
              <code className="rounded bg-ink/5 px-1.5 py-0.5 font-mono text-xs">
                npm run seed
              </code>
              . See the <Link href="/demo">demo guide</Link> for the seeded
              logins.
            </p>
            <p className="mt-3 font-mono text-[11px] text-ink/40">{error}</p>
          </div>
        ) : vendors.length === 0 ? (
          <div className="card mt-8 p-8 text-sm text-ink/60">
            No kitchens yet. Run{" "}
            <code className="rounded bg-ink/5 px-1.5 py-0.5 font-mono text-xs">
              npm run seed
            </code>{" "}
            to load the demo kitchens.
          </div>
        ) : (
          <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {vendors.map((vendor) => (
              <Link
                key={vendor.id}
                href={`/v/${vendor.slug}`}
                className="card group flex flex-col p-6 no-underline transition hover:-translate-y-0.5 hover:border-moss/40"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-xl text-forest">{vendor.name}</h3>
                    <p className="mt-1 text-xs text-ink/50">{vendor.location}</p>
                  </div>
                  <span
                    className={
                      kitchenAvailability(vendor).open
                        ? "pill border-leaf/30 bg-leaf/10 text-forest"
                        : "pill border-ink/15 bg-ink/5 text-ink/45"
                    }
                  >
                    {kitchenAvailability(vendor).open ? "Open" : "Closed"}
                  </span>
                </div>

                <ul className="mt-5 flex-1 space-y-2 border-t border-ink/10 pt-4 text-sm">
                  {vendor.menuItems.length === 0 ? (
                    <li className="text-ink/45">Menu is being updated.</li>
                  ) : (
                    vendor.menuItems.map((item) => (
                      <li key={item.id} className="flex items-center justify-between gap-4">
                        <span className="flex min-w-0 items-center gap-2">
                          {item.imageUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={item.imageUrl}
                              alt=""
                              className="h-8 w-8 shrink-0 rounded-lg object-cover"
                              loading="lazy"
                            />
                          ) : null}
                          <span className="truncate text-ink/75">{item.name}</span>
                          <span className="hidden shrink-0 text-[10px] font-semibold uppercase tracking-wide text-ink/35 sm:inline">
                            {item.category}
                          </span>
                        </span>
                        <span className="shrink-0 font-mono text-xs text-ink/55">
                          {formatNaira(item.priceKobo)}
                        </span>
                      </li>
                    ))
                  )}
                </ul>

                <div className="mt-5 flex items-center justify-between border-t border-ink/10 pt-4 text-xs text-ink/50">
                  <span>~{vendor.prepMinutes} min prep</span>
                  <span className="font-semibold text-forest group-hover:text-clay">
                    Order ahead →
                  </span>
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>

      <section className="shell mt-20">
        <div className="grid gap-4 rounded-3xl bg-forest p-8 text-paper sm:p-10 md:grid-cols-3">
          <div>
            <p className="font-display text-3xl text-gold">01</p>
            <h3 className="mt-3 text-lg text-paper">Order and pay</h3>
            <p className="mt-2 text-sm leading-6 text-paper/65">
              Build your tray, choose pickup or a delivery zone, and pay on
              Novac checkout. Card, transfer or USSD.
            </p>
          </div>
          <div>
            <p className="font-display text-3xl text-gold">02</p>
            <h3 className="mt-3 text-lg text-paper">Verified, then cooked</h3>
            <p className="mt-2 text-sm leading-6 text-paper/65">
              We confirm the payment with Novac Verify, reference, amount and
              currency, before the kitchen gets the ticket.
            </p>
          </div>
          <div>
            <p className="font-display text-3xl text-gold">03</p>
            <h3 className="mt-3 text-lg text-paper">Collect or get it delivered</h3>
            <p className="mt-2 text-sm leading-6 text-paper/65">
              Pickup orders show a six-character code at the counter. Delivery
              orders are matched to a rider, and the four-digit delivery code
              confirms the handoff at your door.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
