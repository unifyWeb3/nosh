import Link from "next/link";

export function SiteFooter() {
  return (
    <footer className="mt-20 border-t border-ink/10 bg-forest text-paper/80">
      <div className="shell grid gap-8 py-12 md:grid-cols-[1.4fr_1fr_1fr]">
        <div>
          <p className="font-display text-2xl font-semibold text-paper">
            nosh<span className="text-gold">.</span>
          </p>
          <p className="mt-3 max-w-sm text-sm leading-6 text-paper/65">
            Pre-order from campus kitchens around OAU. Pay with Novac, walk in
            when it is ready, then collect with a six-character code or have a
            Nosh rider deliver it to your zone.
          </p>
        </div>
        <div className="text-sm">
          <p className="eyebrow text-gold/80">Students</p>
          <ul className="mt-3 space-y-2">
            <li>
              <Link href="/#kitchens" className="no-underline hover:text-paper">
                Browse kitchens
              </Link>
            </li>
            <li>
              <Link href="/#my-orders" className="no-underline hover:text-paper">
                My orders
              </Link>
            </li>
            <li>
              <Link href="/#good-to-know" className="no-underline hover:text-paper">
                Good to know
              </Link>
            </li>
            <li>
              <Link href="/demo" className="no-underline hover:text-paper">
                Demo guide
              </Link>
            </li>
          </ul>
        </div>
        <div className="text-sm">
          <p className="eyebrow text-gold/80">Operators</p>
          <ul className="mt-3 space-y-2">
            <li>
              <Link href="/vendor" className="no-underline hover:text-paper">
                Vendor console
              </Link>
            </li>
            <li>
              <a
                href="/api/health"
                className="no-underline hover:text-paper"
              >
                System health
              </a>
            </li>
          </ul>
        </div>
      </div>
      <div className="border-t border-paper/10">
        <div className="shell flex flex-col gap-2 py-5 text-xs text-paper/50 sm:flex-row sm:items-center sm:justify-between">
          <p>Nosh · GDG OAU × Novac Builders Jam 2026</p>
          <p>Payments verified by Novac. No payment, no kitchen ticket.</p>
        </div>
      </div>
    </footer>
  );
}
