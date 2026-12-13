"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { formatNaira } from "@/lib/money";
import { rememberOrder } from "@/lib/my-orders";

export interface BuilderItem {
  id: string;
  name: string;
  description: string | null;
  priceKobo: number;
  available: boolean;
}

interface OrderBuilderProps {
  vendor: {
    slug: string;
    name: string;
    isOpen: boolean;
    prepMinutes: number;
  };
  items: BuilderItem[];
  platformFeeKobo: number;
}

const PICKUP_SLOTS = [
  "ASAP",
  "Within 15 minutes",
  "Within 30 minutes",
  "Within 1 hour",
];

export function OrderBuilder({ vendor, items, platformFeeKobo }: OrderBuilderProps) {
  const [cart, setCart] = useState<Record<string, number>>({});
  const [query, setQuery] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [pickupSlot, setPickupSlot] = useState(PICKUP_SLOTS[0]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [failedReference, setFailedReference] = useState<string | null>(null);

  const lines = useMemo(
    () =>
      items
        .filter((item) => (cart[item.id] ?? 0) > 0)
        .map((item) => ({ ...item, quantity: cart[item.id] })),
    [cart, items]
  );

  const visibleItems = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const matches = needle
      ? items.filter(
          (item) =>
            item.name.toLowerCase().includes(needle) ||
            (item.description ?? "").toLowerCase().includes(needle)
        )
      : items;
    // Available dishes first; the sort is stable so the kitchen's own order
    // survives inside each group.
    return [...matches].sort(
      (a, b) => Number(b.available) - Number(a.available)
    );
  }, [items, query]);

  const subtotalKobo = lines.reduce(
    (sum, line) => sum + line.priceKobo * line.quantity,
    0
  );
  const totalKobo = subtotalKobo + platformFeeKobo;
  const itemCount = lines.reduce((sum, line) => sum + line.quantity, 0);

  function add(id: string) {
    setError(null);
    setCart((current) => ({ ...current, [id]: Math.min(20, (current[id] ?? 0) + 1) }));
  }

  function remove(id: string) {
    setCart((current) => {
      const next = { ...current };
      const value = (next[id] ?? 0) - 1;
      if (value <= 0) delete next[id];
      else next[id] = value;
      return next;
    });
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    setError(null);
    setFailedReference(null);

    if (!vendor.isOpen) {
      setError("This kitchen is closed right now.");
      return;
    }
    if (lines.length === 0) {
      setError("Add at least one item to your tray.");
      return;
    }

    setSubmitting(true);
    try {
      const response = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          vendorSlug: vendor.slug,
          items: lines.map((line) => ({
            menuItemId: line.id,
            quantity: line.quantity,
          })),
          customerName: name,
          customerPhone: phone,
          customerEmail: email,
          pickupSlot,
        }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        error?: string;
        orderReference?: string;
        paymentRedirectUrl?: string;
      };

      if (!response.ok || !data.paymentRedirectUrl) {
        setError(data.error ?? "Could not start checkout. Please try again.");
        if (data.orderReference) setFailedReference(data.orderReference);
        setSubmitting(false);
        return;
      }

      if (data.orderReference) {
        rememberOrder({
          reference: data.orderReference,
          vendorName: vendor.name,
          totalKobo,
          at: new Date().toISOString(),
        });
      }
      window.location.assign(data.paymentRedirectUrl);
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : "Network error. Please try again."
      );
      setSubmitting(false);
    }
  }

  return (
    <div className="mt-8 grid gap-8 lg:grid-cols-[1.5fr_1fr] lg:items-start">
      <section aria-labelledby="menu-heading">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 id="menu-heading" className="text-2xl text-forest">
              Menu
            </h2>
            <p className="mt-1 text-xs text-ink/45">
              {items.filter((item) => item.available).length} available
            </p>
          </div>
          <div className="w-full sm:w-56">
            <label className="sr-only" htmlFor="menu-search">
              Search the menu
            </label>
            <input
              id="menu-search"
              className="field"
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search the menu"
              autoComplete="off"
            />
          </div>
        </div>

        <ul className="mt-4 divide-y divide-ink/10 rounded-2xl border border-ink/10 bg-white/60">
          {items.length === 0 ? (
            <li className="p-6 text-sm text-ink/55">
              This kitchen has not published a menu yet.
            </li>
          ) : visibleItems.length === 0 ? (
            <li className="p-6 text-sm text-ink/55">
              No dishes match “{query.trim()}”.{" "}
              <button
                type="button"
                onClick={() => setQuery("")}
                className="font-semibold text-forest underline"
              >
                Clear search
              </button>
            </li>
          ) : (
            visibleItems.map((item) => {
              const quantity = cart[item.id] ?? 0;
              return (
                <li
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-4 p-5"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <p className="font-semibold text-ink">{item.name}</p>
                      {!item.available ? (
                        <span className="pill border-ink/15 bg-ink/5 text-ink/45">
                          Sold out
                        </span>
                      ) : null}
                    </div>
                    {item.description ? (
                      <p className="mt-1 max-w-md text-xs leading-5 text-ink/50">
                        {item.description}
                      </p>
                    ) : null}
                    <p className="mt-2 font-mono text-sm text-forest">
                      {formatNaira(item.priceKobo)}
                    </p>
                  </div>

                  {item.available ? (
                    quantity > 0 ? (
                      <div className="flex items-center gap-2 rounded-full border border-forest/25 bg-white px-1.5 py-1">
                        <button
                          type="button"
                          onClick={() => remove(item.id)}
                          className="h-7 w-7 rounded-full text-lg leading-none text-forest hover:bg-forest/10"
                          aria-label={`Remove one ${item.name}`}
                        >
                          −
                        </button>
                        <span className="w-5 text-center font-mono text-sm">
                          {quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() => add(item.id)}
                          className="h-7 w-7 rounded-full text-lg leading-none text-forest hover:bg-forest/10"
                          aria-label={`Add another ${item.name}`}
                        >
                          +
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => add(item.id)}
                        className="btn-ghost btn-small"
                      >
                        Add
                      </button>
                    )
                  ) : null}
                </li>
              );
            })
          )}
        </ul>
      </section>

      <aside className="card sticky top-24 p-6">
        <div className="flex items-center justify-between">
          <h2 className="text-xl text-forest">Your tray</h2>
          <span className="text-xs text-ink/45">{itemCount} item{itemCount === 1 ? "" : "s"}</span>
        </div>

        {lines.length === 0 ? (
          <p className="mt-4 rounded-xl border border-dashed border-ink/15 p-4 text-sm text-ink/45">
            Nothing here yet. Add something from the menu.
          </p>
        ) : (
          <ul className="mt-4 space-y-2">
            {lines.map((line) => (
              <li key={line.id} className="flex items-start justify-between gap-3 text-sm">
                <span className="text-ink/75">
                  {line.name}
                  <span className="ml-1.5 font-mono text-xs text-ink/45">
                    ×{line.quantity}
                  </span>
                </span>
                <span className="shrink-0 font-mono text-xs text-ink/60">
                  {formatNaira(line.priceKobo * line.quantity)}
                </span>
              </li>
            ))}
          </ul>
        )}

        <dl className="mt-5 space-y-2 border-t border-ink/10 pt-4 text-sm">
          <div className="flex justify-between text-ink/65">
            <dt>Subtotal</dt>
            <dd className="font-mono text-xs">{formatNaira(subtotalKobo)}</dd>
          </div>
          <div className="flex justify-between text-ink/65">
            <dt>Platform fee</dt>
            <dd className="font-mono text-xs">{formatNaira(platformFeeKobo)}</dd>
          </div>
          <div className="flex justify-between border-t border-ink/10 pt-2 font-semibold text-forest">
            <dt>Total</dt>
            <dd className="font-mono text-sm">{formatNaira(totalKobo)}</dd>
          </div>
        </dl>

        <form onSubmit={submit} className="mt-5 space-y-3">
          <div>
            <label className="label" htmlFor="customer-name">
              Name
            </label>
            <input
              id="customer-name"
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
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label" htmlFor="customer-phone">
                Phone
              </label>
              <input
                id="customer-phone"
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
              <label className="label" htmlFor="pickup-slot">
                Pickup
              </label>
              <select
                id="pickup-slot"
                className="field"
                value={pickupSlot}
                onChange={(event) => setPickupSlot(event.target.value)}
              >
                {PICKUP_SLOTS.map((slot) => (
                  <option key={slot} value={slot}>
                    {slot}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label className="label" htmlFor="customer-email">
              Email
            </label>
            <input
              id="customer-email"
              className="field"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="you@oauife.edu.ng"
              autoComplete="email"
              required
            />
          </div>

          {error ? (
            <div className="rounded-xl border border-clay/30 bg-clay/5 p-3 text-xs leading-5 text-clay">
              <p>{error}</p>
              {failedReference ? (
                <Link
                  href={`/o/${failedReference}`}
                  className="mt-1 inline-block font-semibold underline"
                >
                  Open order {failedReference}
                </Link>
              ) : null}
            </div>
          ) : null}

          <button
            type="submit"
            className="btn-primary w-full"
            disabled={submitting || lines.length === 0 || !vendor.isOpen}
          >
            {submitting
              ? "Opening Novac checkout…"
              : vendor.isOpen
                ? `Pay ${formatNaira(totalKobo)}`
                : "Kitchen closed"}
          </button>
          <p className="text-center text-[11px] leading-5 text-ink/40">
            You will pay on Novac checkout. Your kitchen ticket is created only
            after Novac Verify confirms the payment.
          </p>
        </form>
      </aside>
    </div>
  );
}
