"use client";

import { useState } from "react";
import Link from "next/link";
import { rememberedOrderReferences } from "@/lib/my-orders";

type Mode = "login" | "register";

export function StudentLogin({
  initialMode = "login",
  nextPath = "/me",
}: {
  initialMode?: Mode;
  nextPath?: string;
}) {
  const [mode, setMode] = useState<Mode>(initialMode);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [attached, setAttached] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setError(null);

    try {
      const response = await fetch(
        mode === "register" ? "/api/student/register" : "/api/student/login",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...(mode === "register"
              ? { name, email: email.trim() || undefined }
              : {}),
            phone,
            pin,
            orderReferences: rememberedOrderReferences(),
          }),
        }
      );
      const body = (await response.json().catch(() => ({}))) as {
        error?: string;
        attached?: number;
      };
      if (!response.ok) {
        setError(body.error ?? "Could not sign in. Check your details.");
        setSubmitting(false);
        return;
      }
      setAttached(body.attached ?? 0);
      const destination =
        nextPath.startsWith("/") && !nextPath.startsWith("//") ? nextPath : "/me";
      window.location.assign(destination);
    } catch {
      setError("Network error. Check your connection and try again.");
      setSubmitting(false);
    }
  }

  function switchMode(next: Mode) {
    setMode(next);
    setError(null);
  }

  return (
    <div className="shell flex min-h-[70vh] items-center py-10 sm:py-14">
      <div className="mx-auto grid w-full max-w-4xl gap-8 md:grid-cols-[1.05fr_1fr] md:items-center">
        <div>
          <p className="eyebrow">Your Nosh account</p>
          <h1 className="mt-3 text-balance text-4xl text-forest sm:text-5xl">
            Your orders, in one place.
          </h1>
          <p className="mt-4 max-w-md text-sm leading-6 text-ink/65">
            An account is optional. Ordering as a guest always works. Sign in to
            keep your history, save your details and rebuild a past order in one
            tap.
          </p>
          <ul className="mt-6 space-y-2 text-sm text-ink/60">
            <li>No SMS codes, just the phone number and PIN you choose.</li>
            <li>Guest orders already on this phone attach when you sign in.</li>
            <li>Sign out any time from the account page.</li>
          </ul>
        </div>

        <div className="card p-6 sm:p-8">
          <div className="flex rounded-xl border border-ink/10 bg-white/50 p-1 text-xs font-semibold">
            <button
              type="button"
              className={`flex-1 rounded-lg px-3 py-2 ${
                mode === "login" ? "bg-forest text-paper" : "text-ink/55"
              }`}
              onClick={() => switchMode("login")}
            >
              Sign in
            </button>
            <button
              type="button"
              className={`flex-1 rounded-lg px-3 py-2 ${
                mode === "register" ? "bg-forest text-paper" : "text-ink/55"
              }`}
              onClick={() => switchMode("register")}
            >
              Create account
            </button>
          </div>

          <h2 className="mt-5 text-xl text-forest">
            {mode === "register" ? "Create your account" : "Welcome back"}
          </h2>
          <p className="mt-1 text-xs leading-5 text-ink/45">
            {mode === "register"
              ? "Use the phone number you order with, so your guest orders attach."
              : "Use the phone number and PIN you set when you created the account."}
          </p>

          <form onSubmit={submit} className="mt-5 space-y-3.5">
            {mode === "register" ? (
              <div>
                <label className="label" htmlFor="student-name">
                  Name
                </label>
                <input
                  id="student-name"
                  className="field"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="Ada Obi"
                  autoComplete="name"
                  required
                  minLength={2}
                  maxLength={80}
                />
              </div>
            ) : null}

            <div>
              <label className="label" htmlFor="student-phone">
                Phone
              </label>
              <input
                id="student-phone"
                className="field"
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
                placeholder="08012345678"
                inputMode="tel"
                autoComplete="tel"
                required
              />
            </div>

            {mode === "register" ? (
              <div>
                <label className="label" htmlFor="student-email">
                  Email (optional, for receipts)
                </label>
                <input
                  id="student-email"
                  className="field"
                  type="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="you@oauife.edu.ng"
                  autoComplete="email"
                  maxLength={140}
                />
              </div>
            ) : null}

            <div>
              <label className="label" htmlFor="student-pin">
                6-digit PIN
              </label>
              <input
                id="student-pin"
                className="field font-mono tracking-[0.3em]"
                value={pin}
                onChange={(event) =>
                  setPin(event.target.value.replace(/\D/g, "").slice(0, 6))
                }
                inputMode="numeric"
                autoComplete={mode === "register" ? "new-password" : "one-time-code"}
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
            {attached !== null ? (
              <p className="rounded-xl border border-leaf/30 bg-leaf/5 p-3 text-xs leading-5 text-forest">
                Signed in. {attached > 0
                  ? `${attached} guest order${attached === 1 ? "" : "s"} added to your history.`
                  : "Taking you to your account."}
              </p>
            ) : null}

            <button
              type="submit"
              className="btn-primary w-full"
              disabled={submitting}
            >
              {submitting
                ? mode === "register"
                  ? "Creating account..."
                  : "Signing in..."
                : mode === "register"
                  ? "Create account"
                  : "Sign in"}
            </button>
          </form>

          <p className="mt-4 text-[11px] leading-5 text-ink/40">
            Prefer to stay a guest? <Link href="/">Keep ordering without an account</Link>.
          </p>
        </div>
      </div>
    </div>
  );
}
