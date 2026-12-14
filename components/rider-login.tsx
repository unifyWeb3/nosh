"use client";

import { useState } from "react";
import Link from "next/link";

export function RiderLogin() {
  const [phone, setPhone] = useState("");
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const response = await fetch("/api/rider/login", {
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
      window.location.assign("/rider");
    } catch {
      setError("Network error. Try again.");
      setSubmitting(false);
    }
  }

  return (
    <div className="shell flex min-h-[80vh] items-center py-10">
      <div className="mx-auto grid w-full max-w-4xl gap-8 md:grid-cols-[1.1fr_1fr] md:items-center">
        <div>
          <p className="eyebrow">Nosh riders</p>
          <h1 className="mt-3 text-balance text-4xl text-forest sm:text-5xl">
            Deliver campus food, on your schedule.
          </h1>
          <p className="mt-4 max-w-md text-sm leading-6 text-ink/65">
            Open jobs appear here once a kitchen marks a delivery order ready.
            Take a job, confirm pickup with the kitchen code, then complete it
            with the student&apos;s 4-digit delivery code.
          </p>
          <ul className="mt-6 space-y-2 text-sm text-ink/60">
            <li>· Every job shows the zone, landmark and fee before you take it.</li>
            <li>· Call the student from the job card while the delivery is active.</li>
            <li>· Your delivery fees add up under earnings and are paid by transfer.</li>
          </ul>
        </div>

        <div className="card p-6 sm:p-8">
          <h2 className="text-xl text-forest">Rider sign in</h2>
          <p className="mt-1 text-xs leading-5 text-ink/45">
            Use the phone number and six-digit PIN the Nosh team set for you.
            New rider accounts need admin approval before the first sign in.
          </p>
          <form onSubmit={submit} className="mt-5 space-y-4">
            <div>
              <label className="label" htmlFor="rider-phone">
                Phone
              </label>
              <input
                id="rider-phone"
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
              <label className="label" htmlFor="rider-pin">
                PIN
              </label>
              <input
                id="rider-pin"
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
              {submitting ? "Signing in..." : "Open rider jobs"}
            </button>
          </form>
          <p className="mt-4 text-[11px] leading-5 text-ink/40">
            The demo rider account is listed in the repository README. See the{" "}
            <Link href="/demo">demo guide</Link> for the full walkthrough.
          </p>
        </div>
      </div>
    </div>
  );
}
