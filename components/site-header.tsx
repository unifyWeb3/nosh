import Link from "next/link";
import { isTestMode } from "@/lib/env";

export function SiteHeader() {
  const testMode = isTestMode();

  return (
    <header className="sticky top-0 z-40 border-b border-ink/10 bg-paper/90 backdrop-blur">
      <div className="shell flex h-16 items-center justify-between gap-4">
        <Link
          href="/"
          className="group flex items-center gap-2.5 no-underline"
          aria-label="Nosh home"
        >
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-forest text-paper">
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              aria-hidden="true"
            >
              <path
                d="M4 10h16a8 8 0 0 1-16 0Z"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinejoin="round"
              />
              <path
                d="M9 7c0-1.2 1-1.4 1-2.5M13 7c0-1.2 1-1.4 1-2.5M7 20h10"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
            </svg>
          </span>
          <span className="font-display text-2xl font-semibold tracking-tight text-forest no-underline">
            nosh<span className="text-clay">.</span>
          </span>
        </Link>

        <nav className="hidden items-center gap-6 text-sm font-medium text-ink/70 sm:flex">
          <Link href="/#kitchens" className="no-underline hover:text-forest">
            Kitchens
          </Link>
          <Link href="/#my-orders" className="no-underline hover:text-forest">
            My orders
          </Link>
          <Link href="/me" className="no-underline hover:text-forest">
            Account
          </Link>
          <Link href="/demo" className="no-underline hover:text-forest">
            Demo
          </Link>
        </nav>

        <div className="flex items-center gap-2">
          <Link
            href="/me"
            className="text-xs font-semibold text-ink/60 no-underline hover:text-forest sm:hidden"
          >
            Account
          </Link>
          {testMode ? (
            <span
              className="pill border-clay/35 bg-clay/10 text-clay"
              title="Novac keys are in test mode. Refunds and payouts that Novac refuses are recorded as SIMULATED."
            >
              Test mode
            </span>
          ) : (
            <span className="pill border-leaf/30 bg-leaf/10 text-forest">
              Live
            </span>
          )}
        </div>
      </div>
    </header>
  );
}
