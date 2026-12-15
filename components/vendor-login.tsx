"use client";

import { useState } from "react";
import Link from "next/link";
import {
  DEMO_MULTI_KITCHEN_LOGIN,
  DEMO_PIN,
  DEMO_VENDOR_LOGINS,
} from "@/lib/demo-accounts";

interface VendorLoginProps {
  demo?: boolean;
  initialPhone?: string;
}

export function VendorLogin({ demo = false, initialPhone }: VendorLoginProps) {
  const matchedKitchen = demo
    ? DEMO_VENDOR_LOGINS.find((entry) => entry.phone === initialPhone)
    : undefined;
  const matchedOwner =
    demo && DEMO_MULTI_KITCHEN_LOGIN.phone === initialPhone
      ? DEMO_MULTI_KITCHEN_LOGIN
      : undefined;
  const initialAccount = matchedKitchen?.name ?? matchedOwner?.name ?? null;

  const [phone, setPhone] = useState(
    matchedKitchen?.phone ?? matchedOwner?.phone ?? ""
  );
  const [pin, setPin] = useState(initialAccount ? DEMO_PIN : "");
  const [filled, setFilled] = useState<string | null>(initialAccount);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  function useAccount(name: string, number: string) {
    setPhone(number);
    setPin(DEMO_PIN);
    setFilled(name);
    setError(null);
    document.getElementById("staff-phone")?.focus({ preventScroll: true });
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const response = await fetch("/api/vendor/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone, pin }),
      });
      const body = (await response.json().catch(() => ({}))) as {
        error?: string;
      };
      if (!response.ok) {
        setError(body.error ?? "Could not sign in.");
        setSubmitting(false);
        return;
      }
      window.location.assign("/vendor");
    } catch {
      setError("Network error. Try again.");
      setSubmitting(false);
    }
  }

  return (
    <div className="shell flex min-h-[80vh] items-center py-10">
      <div className="mx-auto grid w-full max-w-4xl gap-8 md:grid-cols-[1.1fr_1fr] md:items-center">
        <div>
          <p className="eyebrow">Vendor console</p>
          <h1 className="mt-3 text-balance text-4xl text-forest sm:text-5xl">
            The kitchen side of Nosh.
          </h1>
          <p className="mt-4 max-w-md text-sm leading-6 text-ink/65">
            Paid orders arrive after Novac Verify. Accept within 10 minutes,
            mark ready, and collect with the student&apos;s code. The console
            refreshes every five seconds and chimes on a new order.
          </p>
          <ul className="mt-6 space-y-2 text-sm text-ink/60">
            <li>· Each kitchen signs in with its own staff number.</li>
            <li>· No payment confirmation, no ticket.</li>
            <li>· Unaccepted orders refund automatically after 10 minutes.</li>
            <li>· Sign out properly to switch kitchens on a shared phone.</li>
          </ul>
        </div>

        <div className="card p-6 sm:p-8">
          <h2 className="text-xl text-forest">Staff sign in</h2>
          <p className="mt-1 text-xs leading-5 text-ink/45">
            Use the staff phone number and the six-digit staff PIN. This is not
            the admin password, and numbers outside the staff list are refused.
          </p>
          <form onSubmit={submit} className="mt-5 space-y-4">
            <div>
              <label className="label" htmlFor="staff-phone">
                Phone
              </label>
              <input
                id="staff-phone"
                className="field"
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
                placeholder="08012345678"
                inputMode="tel"
                autoComplete="tel"
                required
              />
            </div>
            <div>
              <label className="label" htmlFor="staff-pin">
                PIN
              </label>
              <input
                id="staff-pin"
                className="field font-mono tracking-[0.3em]"
                value={pin}
                onChange={(event) =>
                  setPin(event.target.value.replace(/\D/g, "").slice(0, 6))
                }
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder="••••••"
                required
                pattern="\d{6}"
              />
            </div>
            {filled ? (
              <p className="text-[11px] leading-5 text-forest/70" role="status">
                Filled {filled}. Tap Open the console.
              </p>
            ) : null}
            {error ? (
              <p className="rounded-xl border border-clay/30 bg-clay/5 p-3 text-xs leading-5 text-clay">
                {error}
              </p>
            ) : null}
            <button
              type="submit"
              className="btn-primary w-full"
              disabled={submitting}
            >
              {submitting ? "Signing in..." : "Open the console"}
            </button>
          </form>

          {demo ? (
            <div className="mt-6 border-t border-ink/10 pt-5">
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-ink/45">
                Demo kitchens
              </p>
              <p className="mt-1 text-[11px] leading-5 text-ink/45">
                Each kitchen has its own number. Tap one to fill the form. The
                PIN for every demo account is{" "}
                <span className="font-mono">{DEMO_PIN}</span>.
              </p>
              <ul className="mt-3 space-y-2">
                {DEMO_VENDOR_LOGINS.map((entry) => (
                  <li
                    key={entry.phone}
                    className="flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-forest">
                        {entry.name}
                      </p>
                      <p className="font-mono text-[11px] text-ink/50">
                        {entry.phone}
                        {entry.note ? ` · ${entry.note}` : ""}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => useAccount(entry.name, entry.phone)}
                      className="rounded-full border border-ink/15 px-3 py-1 text-[11px] font-semibold text-forest transition hover:border-forest hover:bg-forest hover:text-paper"
                    >
                      Use
                    </button>
                  </li>
                ))}
                <li className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-forest">
                      {DEMO_MULTI_KITCHEN_LOGIN.name}
                    </p>
                    <p className="font-mono text-[11px] text-ink/50">
                      {DEMO_MULTI_KITCHEN_LOGIN.phone} ·{" "}
                      {DEMO_MULTI_KITCHEN_LOGIN.note}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      useAccount(
                        DEMO_MULTI_KITCHEN_LOGIN.name,
                        DEMO_MULTI_KITCHEN_LOGIN.phone
                      )
                    }
                    className="rounded-full border border-ink/15 px-3 py-1 text-[11px] font-semibold text-forest transition hover:border-forest hover:bg-forest hover:text-paper"
                  >
                    Use
                  </button>
                </li>
              </ul>
            </div>
          ) : null}

          <p className="mt-4 text-[11px] leading-5 text-ink/40">
            See the <Link href="/demo">demo guide</Link> for the full
            walkthrough, including how to accept an order.
          </p>
        </div>
      </div>
    </div>
  );
}
