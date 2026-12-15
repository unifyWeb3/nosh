"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { formatNaira } from "@/lib/money";
import { rememberOrder } from "@/lib/my-orders";
import { formatTimeLagos } from "@/lib/time";

export interface BuilderModifier {
  id: string;
  name: string;
  priceKobo: number;
  available: boolean;
}

export interface BuilderItem {
  id: string;
  name: string;
  description: string | null;
  category: string;
  imageUrl: string | null;
  priceKobo: number;
  available: boolean;
  modifiers: BuilderModifier[];
}

interface OrderBuilderProps {
  vendor: {
    slug: string;
    name: string;
    kind: "KITCHEN" | "TRANSPORT";
    isOpen: boolean;
    prepMinutes: number;
  };
  items: BuilderItem[];
  platformFeeKobo: number;
  deliveryAvailable?: boolean;
  deliveryZones?: Array<{ id: string; name: string; feeKobo: number }>;
  savedSpots?: Array<{ id: string; label: string; hall: string; detail: string }>;
  defaults?: {
    name: string;
    phone: string;
    email: string;
  };
  reorder?: {
    reference: string;
    lines: CartLineState[];
    notice: string | null;
  };
}

type PickupChoice = "ASAP" | "30" | "60" | "later";

const PICKUP_SLOT_BY_CHOICE: Record<PickupChoice, string> = {
  ASAP: "ASAP",
  "30": "In 30 minutes",
  "60": "In 1 hour",
  later: "Later today",
};

interface CartLineState {
  menuItemId: string;
  quantity: number;
  modifierIds: string[];
}

interface TrayLine extends CartLineState {
  key: string;
  item: BuilderItem;
  unitPriceKobo: number;
  modifierText: string;
}

function lineKey(menuItemId: string, modifierIds: string[]): string {
  return `${menuItemId}:${[...modifierIds].sort().join(",")}`;
}

function cartFromLines(lines: CartLineState[]): Record<string, CartLineState> {
  const next: Record<string, CartLineState> = {};
  for (const line of lines) {
    next[lineKey(line.menuItemId, line.modifierIds)] = {
      menuItemId: line.menuItemId,
      quantity: line.quantity,
      modifierIds: line.modifierIds,
    };
  }
  return next;
}

function unitPriceKobo(item: BuilderItem, modifierIds: string[]): number {
  const mods = item.modifiers.filter((mod) => modifierIds.includes(mod.id));
  return item.priceKobo + mods.reduce((sum, mod) => sum + mod.priceKobo, 0);
}

export function OrderBuilder({
  vendor,
  items,
  platformFeeKobo,
  deliveryAvailable = false,
  deliveryZones = [],
  savedSpots = [],
  defaults,
  reorder,
}: OrderBuilderProps) {
  const [cart, setCart] = useState<Record<string, CartLineState>>(() =>
    reorder ? cartFromLines(reorder.lines) : {}
  );
  const transport = vendor.kind === "TRANSPORT";
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("All");
  const [customizingId, setCustomizingId] = useState<string | null>(null);
  const [pendingModifiers, setPendingModifiers] = useState<Record<string, string[]>>({});
  const [name, setName] = useState(defaults?.name ?? "");
  const [phone, setPhone] = useState(defaults?.phone ?? "");
  const [email, setEmail] = useState(defaults?.email ?? "");
  const [pickupChoice, setPickupChoice] = useState<PickupChoice>("ASAP");
  const [fulfilment, setFulfilment] = useState<"PICKUP" | "DELIVERY">("PICKUP");
  const [deliveryZoneId, setDeliveryZoneId] = useState(
    deliveryZones[0]?.id ?? ""
  );
  const [deliveryLandmark, setDeliveryLandmark] = useState("");
  const [specialInstructions, setSpecialInstructions] = useState("");
  const [someoneElse, setSomeoneElse] = useState(false);
  const [collectorName, setCollectorName] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [failedReference, setFailedReference] = useState<string | null>(null);
  const [checkoutUrl, setCheckoutUrl] = useState<string | null>(null);
  const [pendingReference, setPendingReference] = useState<string | null>(null);
  const [handoff, setHandoff] = useState(false);
  const [showFallback, setShowFallback] = useState(false);
  const inFlightRef = useRef(false);
  const idempotencyKeyRef = useRef<string | null>(null);
  const fallbackTimerRef = useRef<number | null>(null);
  const navigationTimerRef = useRef<number | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!reorder) return;
    // A rebuilt cart goes straight to the checkout form, below the menu.
    const timer = window.setTimeout(() => {
      document
        .getElementById("checkout")
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 120);
    return () => window.clearTimeout(timer);
  }, [reorder]);

  useEffect(() => {
    return () => {
      if (fallbackTimerRef.current) window.clearTimeout(fallbackTimerRef.current);
      if (navigationTimerRef.current) window.clearTimeout(navigationTimerRef.current);
      abortRef.current?.abort();
    };
  }, []);

  const itemById = useMemo(
    () => new Map(items.map((item) => [item.id, item])),
    [items]
  );

  const categories = useMemo(() => {
    const seen: string[] = [];
    for (const item of items) {
      if (!seen.includes(item.category)) seen.push(item.category);
    }
    return ["All", ...seen];
  }, [items]);

  const lines: TrayLine[] = useMemo(
    () =>
      Object.entries(cart)
        .map(([key, line]) => {
          const item = itemById.get(line.menuItemId);
          if (!item) return null;
          const mods = item.modifiers.filter((mod) =>
            line.modifierIds.includes(mod.id)
          );
          return {
            ...line,
            key,
            item,
            unitPriceKobo: unitPriceKobo(item, line.modifierIds),
            modifierText: mods
              .map((mod) =>
                mod.priceKobo > 0
                  ? `${mod.name} (+${formatNaira(mod.priceKobo)})`
                  : mod.name
              )
              .join(", "),
          } satisfies TrayLine;
        })
        .filter((line): line is TrayLine => line !== null),
    [cart, itemById]
  );

  const visibleItems = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const matches = items.filter((item) => {
      if (category !== "All" && item.category !== category) return false;
      if (!needle) return true;
      return (
        item.name.toLowerCase().includes(needle) ||
        (item.description ?? "").toLowerCase().includes(needle) ||
        item.category.toLowerCase().includes(needle)
      );
    });
    return [...matches].sort(
      (a, b) => Number(b.available) - Number(a.available)
    );
  }, [items, query, category]);

  const subtotalKobo = lines.reduce(
    (sum, line) => sum + line.unitPriceKobo * line.quantity,
    0
  );
  const selectedZone =
    deliveryZones.find((zone) => zone.id === deliveryZoneId) ?? null;
  const deliveryFeeKobo =
    fulfilment === "DELIVERY" && selectedZone ? selectedZone.feeKobo : 0;
  const totalKobo = subtotalKobo + platformFeeKobo + deliveryFeeKobo;
  const itemCount = lines.reduce((sum, line) => sum + line.quantity, 0);

  const pickupSlot = transport ? "Today" : PICKUP_SLOT_BY_CHOICE[pickupChoice];
  const etaMinutes =
    pickupChoice === "ASAP"
      ? vendor.prepMinutes
      : pickupChoice === "30"
        ? 30
        : pickupChoice === "60"
          ? 60
          : null;
  const etaLabel =
    etaMinutes !== null
      ? `~${formatTimeLagos(new Date(Date.now() + etaMinutes * 60_000))}`
      : null;

  function changeLine(menuItemId: string, modifierIds: string[], delta: number) {
    setError(null);
    const key = lineKey(menuItemId, modifierIds);
    setCart((current) => {
      const existing = current[key];
      const nextQty = Math.min(
        20,
        Math.max(0, (existing?.quantity ?? 0) + delta)
      );
      const next = { ...current };
      if (nextQty <= 0) delete next[key];
      else
        next[key] = {
          menuItemId,
          quantity: nextQty,
          modifierIds: [...modifierIds],
        };
      return next;
    });
  }

  function togglePendingModifier(itemId: string, modifierId: string) {
    setPendingModifiers((current) => {
      const selected = current[itemId] ?? [];
      return {
        ...current,
        [itemId]: selected.includes(modifierId)
          ? selected.filter((id) => id !== modifierId)
          : [...selected, modifierId],
      };
    });
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlightRef.current) return;
    setError(null);
    setFailedReference(null);
    setShowFallback(false);
    setCheckoutUrl(null);
    setPendingReference(null);

    if (!vendor.isOpen) {
      setError(transport ? "Ticket sales are paused right now." : "This kitchen is closed right now.");
      return;
    }
    if (lines.length === 0) {
      setError(transport ? "Choose at least one route." : "Add at least one item to your tray.");
      return;
    }
    if (deliveryAvailable && fulfilment === "DELIVERY") {
      if (!selectedZone) {
        setError("Choose a delivery zone.");
        return;
      }
      if (deliveryLandmark.trim().length < 3) {
        setError("Add a landmark or hostel so the rider can find you.");
        return;
      }
    }

    if (!idempotencyKeyRef.current) {
      idempotencyKeyRef.current =
        typeof crypto !== "undefined" && "randomUUID" in crypto
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    }

    inFlightRef.current = true;
    setSubmitting(true);
    setHandoff(true);
    const controller = new AbortController();
    abortRef.current = controller;

    // The API call itself gets 20 seconds. The order is server-side
    // idempotent, so a retry resumes the same order and checkout link.
    const apiTimer = window.setTimeout(() => {
      controller.abort();
      inFlightRef.current = false;
      setSubmitting(false);
      setHandoff(false);
      setError(
        "Checkout is taking longer than expected. Tap Pay again to retry. You will not be charged twice."
      );
    }, 20_000);

    try {
      const response = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          vendorSlug: vendor.slug,
          items: lines.map((line) => ({
            menuItemId: line.menuItemId,
            quantity: line.quantity,
            modifierIds: line.modifierIds,
          })),
          customerName: name,
          customerPhone: phone,
          customerEmail: email,
          pickupSlot,
          specialInstructions: specialInstructions.trim() || undefined,
          collectorName:
            fulfilment === "PICKUP" &&
            someoneElse &&
            collectorName.trim()
              ? collectorName.trim()
              : undefined,
          fulfilment: deliveryAvailable ? fulfilment : "PICKUP",
          deliveryZoneId:
            fulfilment === "DELIVERY" ? selectedZone?.id : undefined,
          deliveryLandmark:
            fulfilment === "DELIVERY" ? deliveryLandmark.trim() : undefined,
          idempotencyKey: idempotencyKeyRef.current,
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
        inFlightRef.current = false;
        setSubmitting(false);
        setHandoff(false);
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

      window.clearTimeout(apiTimer);
      setCheckoutUrl(data.paymentRedirectUrl);
      if (data.orderReference) setPendingReference(data.orderReference);
      // Keep the button disabled while the browser leaves for checkout.
      fallbackTimerRef.current = window.setTimeout(
        () => setShowFallback(true),
        8_000
      );
      navigationTimerRef.current = window.setTimeout(() => {
        inFlightRef.current = false;
        setSubmitting(false);
        setHandoff(false);
        setShowFallback(true);
        setError(
          "Checkout did not open automatically. Tap the secure link below, or tap Pay again to resume this order."
        );
      }, 20_000);

      try {
        // Same tab only. Never window.open after an await: in-app browsers
        // (WhatsApp, X) treat that as an unattached popup and block it.
        window.location.assign(data.paymentRedirectUrl);
      } catch {
        setShowFallback(true);
      }
    } catch (submitError) {
      if (controller.signal.aborted) {
        // The 20 second timer already showed the retry message.
        return;
      }
      setError(
        submitError instanceof Error
          ? submitError.message
          : "Network error. Please try again."
      );
      inFlightRef.current = false;
      setSubmitting(false);
      setHandoff(false);
    } finally {
      window.clearTimeout(apiTimer);
    }
  }

  const pickupOptions: Array<{
    value: PickupChoice;
    title: string;
    hint: string;
  }> = [
    {
      value: "ASAP",
      title: "ASAP",
      hint: `Ready in ~${vendor.prepMinutes} min${etaLabel && pickupChoice === "ASAP" ? ` · ${etaLabel}` : ""}`,
    },
    {
      value: "30",
      title: "In 30 min",
      hint: pickupChoice === "30" && etaLabel ? `Around ${etaLabel}` : "A short wait",
    },
    {
      value: "60",
      title: "In 1 hour",
      hint: pickupChoice === "60" && etaLabel ? `Around ${etaLabel}` : "On your schedule",
    },
    { value: "later", title: "Later today", hint: "You choose at the counter" },
  ];

  return (
    <>
      {reorder ? (
        <div className="mt-6 rounded-2xl border border-leaf/25 bg-leaf/5 p-4 text-sm text-forest sm:flex sm:items-center sm:justify-between sm:gap-4">
          <div>
            <p className="font-semibold">
              Cart rebuilt from {reorder.reference}
            </p>
            {reorder.notice ? (
              <p className="mt-1 text-xs leading-5 text-ink/60">{reorder.notice}</p>
            ) : (
              <p className="mt-1 text-xs leading-5 text-ink/60">
                Prices and availability are today&apos;s. Check the tray, then pay.
              </p>
            )}
          </div>
          <Link
            href="/me"
            className="mt-2 inline-flex text-xs font-semibold text-forest no-underline hover:underline sm:mt-0"
          >
            Back to my orders
          </Link>
        </div>
      ) : null}
      <div className="mt-8 grid gap-8 lg:grid-cols-[1.5fr_1fr] lg:items-start">
      <section aria-labelledby="menu-heading">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 id="menu-heading" className="text-2xl text-forest">
              {transport ? "Routes" : "Menu"}
            </h2>
            <p className="mt-1 text-xs text-ink/45">
              {transport
                ? `${items.filter((item) => item.available).length} routes on sale · one ticket per seat, fixed price.`
                : `${items.filter((item) => item.available).length} available · tap Customize for extra protein, spice level and packing preferences.`}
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
              placeholder={transport ? "Search routes" : "Search the menu"}
              autoComplete="off"
            />
          </div>
        </div>

        <div className="mt-4 flex flex-wrap gap-2" role="tablist" aria-label="Menu categories">
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              role="tab"
              aria-selected={category === cat}
              onClick={() => setCategory(cat)}
              className={
                category === cat
                  ? "pill border-forest bg-forest text-paper"
                  : "pill border-ink/15 bg-white/70 text-ink/60 hover:border-forest/40 hover:text-forest"
              }
            >
              {cat}
            </button>
          ))}
        </div>

        <ul className="mt-4 divide-y divide-ink/10 rounded-2xl border border-ink/10 bg-white/60">
          {items.length === 0 ? (
            <li className="p-6 text-sm text-ink/55">
              {transport
                ? "This operator has not published routes yet."
                : "This kitchen has not published a menu yet."}
            </li>
          ) : visibleItems.length === 0 ? (
            <li className="p-6 text-sm text-ink/55">
              No {transport ? "routes" : "dishes"} match your filters.{" "}
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  setCategory("All");
                }}
                className="font-semibold text-forest underline"
              >
                Clear search
              </button>
            </li>
          ) : (
            visibleItems.map((item) => {
              const defaultKey = lineKey(item.id, []);
              const defaultQty = cart[defaultKey]?.quantity ?? 0;
              const itemLineCount = lines
                .filter((line) => line.menuItemId === item.id)
                .reduce((sum, line) => sum + line.quantity, 0);
              const pending = pendingModifiers[item.id] ?? [];
              const isCustomizing = customizingId === item.id;
              return (
                <li key={item.id} className="p-5">
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div className="flex min-w-0 flex-1 items-start gap-4">
                      {item.imageUrl ? (
                        // Kitchen-supplied photo URL (admin-managed).
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={item.imageUrl}
                          alt={item.name}
                          className="h-16 w-16 shrink-0 rounded-xl object-cover"
                          loading="lazy"
                        />
                      ) : (
                        <div className="flex h-16 w-16 shrink-0 flex-col items-center justify-center rounded-xl bg-sand text-forest" aria-hidden="true">
                          <span className="font-display text-lg leading-none">
                            {item.name.slice(0, 1)}
                          </span>
                          <span className="mt-1 px-1 text-center text-[9px] font-semibold uppercase tracking-wide text-ink/50">
                            {item.category}
                          </span>
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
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
                    </div>

                    {item.available ? (
                      <div className="flex items-center gap-2">
                        {item.modifiers.filter((mod) => mod.available).length > 0 &&
                        !transport ? (
                          <button
                            type="button"
                            className="btn-ghost btn-small"
                            aria-expanded={isCustomizing}
                            onClick={() =>
                              setCustomizingId(isCustomizing ? null : item.id)
                            }
                          >
                            Customize
                          </button>
                        ) : null}
                        {defaultQty > 0 ? (
                          <div className="flex items-center gap-2 rounded-full border border-forest/25 bg-white px-1.5 py-1">
                            <button
                              type="button"
                              onClick={() => changeLine(item.id, [], -1)}
                              className="h-7 w-7 rounded-full text-lg leading-none text-forest hover:bg-forest/10"
                              aria-label={`Remove one ${item.name}`}
                            >
                              −
                            </button>
                            <span className="w-5 text-center font-mono text-sm">
                              {defaultQty}
                            </span>
                            <button
                              type="button"
                              onClick={() => changeLine(item.id, [], 1)}
                              className="h-7 w-7 rounded-full text-lg leading-none text-forest hover:bg-forest/10"
                              aria-label={`Add another ${item.name}`}
                            >
                              +
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => changeLine(item.id, [], 1)}
                            className="btn-ghost btn-small"
                          >
                            Add
                            {itemLineCount > 0 ? ` (${itemLineCount})` : ""}
                          </button>
                        )}
                      </div>
                    ) : null}
                  </div>

                  {isCustomizing && item.available ? (                    <div className="mt-4 rounded-xl border border-gold/30 bg-gold/5 p-4">
                      <p className="text-xs font-semibold uppercase tracking-[0.12em] text-ink/50">
                        Make it yours, {item.name}
                      </p>
                      <div className="mt-3 grid gap-2 sm:grid-cols-2">
                        {item.modifiers
                          .filter((mod) => mod.available)
                          .map((mod) => (
                            <label
                              key={mod.id}
                              className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-ink/10 bg-white px-3 py-2 text-sm"
                            >
                              <span className="flex items-center gap-2">
                                <input
                                  type="checkbox"
                                  checked={pending.includes(mod.id)}
                                  onChange={() =>
                                    togglePendingModifier(item.id, mod.id)
                                  }
                                />
                                {mod.name}
                              </span>
                              <span className="font-mono text-xs text-ink/50">
                                {mod.priceKobo > 0
                                  ? `+${formatNaira(mod.priceKobo)}`
                                  : "Free"}
                              </span>
                            </label>
                          ))}
                      </div>
                      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                        <p className="text-xs text-ink/50">
                          Unit price:{" "}
                          <span className="font-mono font-semibold text-forest">
                            {formatNaira(unitPriceKobo(item, pending))}
                          </span>
                        </p>
                        <button
                          type="button"
                          className="btn-primary btn-small"
                          onClick={() => {
                            changeLine(item.id, pending, 1);
                            setCustomizingId(null);
                          }}
                        >
                          Add customized item
                        </button>
                      </div>
                    </div>
                  ) : null}
                </li>
              );
            })
          )}
        </ul>
      </section>

      <aside id="checkout" className="card scroll-mt-24 p-6 lg:sticky lg:top-24">
        <div className="flex items-center justify-between">
          <h2 className="text-xl text-forest">Your tray</h2>
          <span className="text-xs text-ink/45">
            {itemCount} item{itemCount === 1 ? "" : "s"}
          </span>
        </div>

        {lines.length === 0 ? (
          <p className="mt-4 rounded-xl border border-dashed border-ink/15 p-4 text-sm text-ink/45">
            Nothing here yet. Add something from the menu.
          </p>
        ) : (
          <ul className="mt-4 space-y-3">
            {lines.map((line) => (
              <li key={line.key} className="flex items-start justify-between gap-3 text-sm">
                <div className="min-w-0">
                  <p className="text-ink/75">
                    {line.item.name}
                    {line.modifierText ? (
                      <span className="block text-xs text-ink/45">
                        + {line.modifierText}
                      </span>
                    ) : null}
                  </p>
                  <div className="mt-1 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => changeLine(line.menuItemId, line.modifierIds, -1)}
                      className="flex h-6 w-6 items-center justify-center rounded-full border border-ink/15 text-forest hover:bg-forest/10"
                      aria-label={`Remove one ${line.item.name}`}
                    >
                      −
                    </button>
                    <span className="w-5 text-center font-mono text-xs">
                      {line.quantity}
                    </span>
                    <button
                      type="button"
                      onClick={() => changeLine(line.menuItemId, line.modifierIds, 1)}
                      className="flex h-6 w-6 items-center justify-center rounded-full border border-ink/15 text-forest hover:bg-forest/10"
                      aria-label={`Add another ${line.item.name}`}
                    >
                      +
                    </button>
                  </div>
                </div>
                <span className="shrink-0 font-mono text-xs text-ink/60">
                  {formatNaira(line.unitPriceKobo * line.quantity)}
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
          {fulfilment === "DELIVERY" ? (
            <div className="flex justify-between text-ink/65">
              <dt>Delivery{selectedZone ? ` · ${selectedZone.name}` : ""}</dt>
              <dd className="font-mono text-xs">{formatNaira(deliveryFeeKobo)}</dd>
            </div>
          ) : null}
          <div className="flex justify-between border-t border-ink/10 pt-2 font-semibold text-forest">
            <dt>Total</dt>
            <dd className="font-mono text-sm">{formatNaira(totalKobo)}</dd>
          </div>
        </dl>

        <div className="mt-4 rounded-xl bg-forest/5 p-3 text-[11px] leading-5 text-ink/60">
          <p className="font-semibold text-ink/75">Before you pay</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-4">
            <li>The kitchen has 10 minutes to accept, otherwise you’re refunded in full automatically.</li>
            {fulfilment === "DELIVERY" ? (
              <>
                <li>A rider is matched once the food is ready. If nobody takes it in 15 minutes, you can switch to pickup and get the delivery fee back.</li>
                <li>Give the rider the 4-digit delivery code when your food arrives.</li>
              </>
            ) : (
              <>
                <li>Ready food is kept warm for about 30 minutes.</li>
                <li>Your pickup code works once, at the counter.</li>
              </>
            )}
          </ul>
        </div>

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

          {deliveryAvailable && deliveryZones.length > 0 ? (
            <fieldset>
              <legend className="label">Pickup or delivery?</legend>
              <div className="grid grid-cols-2 gap-2">
                <label
                  className={`cursor-pointer rounded-xl border px-3 py-2.5 text-left transition ${
                    fulfilment === "PICKUP"
                      ? "border-forest bg-forest text-paper"
                      : "border-ink/15 bg-white/70 text-ink/70 hover:border-forest/40"
                  }`}
                >
                  <input
                    type="radio"
                    name="fulfilment"
                    className="sr-only"
                    checked={fulfilment === "PICKUP"}
                    onChange={() => setFulfilment("PICKUP")}
                  />
                  <span className="block text-sm font-semibold">Pickup</span>
                  <span
                    className={`mt-0.5 block text-[11px] ${
                      fulfilment === "PICKUP" ? "text-paper/70" : "text-ink/45"
                    }`}
                  >
                    Collect with your code
                  </span>
                </label>
                <label
                  className={`cursor-pointer rounded-xl border px-3 py-2.5 text-left transition ${
                    fulfilment === "DELIVERY"
                      ? "border-forest bg-forest text-paper"
                      : "border-ink/15 bg-white/70 text-ink/70 hover:border-forest/40"
                  }`}
                >
                  <input
                    type="radio"
                    name="fulfilment"
                    className="sr-only"
                    checked={fulfilment === "DELIVERY"}
                    onChange={() => setFulfilment("DELIVERY")}
                  />
                  <span className="block text-sm font-semibold">Delivery</span>
                  <span
                    className={`mt-0.5 block text-[11px] ${
                      fulfilment === "DELIVERY" ? "text-paper/70" : "text-ink/45"
                    }`}
                  >
                    Rider brings it to you
                  </span>
                </label>
              </div>
            </fieldset>
          ) : null}

          {fulfilment === "DELIVERY" ? (
            <div className="space-y-3 rounded-xl border border-forest/20 bg-forest/5 p-3">
              <div>
                <label className="label" htmlFor="delivery-zone">
                  Delivery zone
                </label>
                <select
                  id="delivery-zone"
                  className="field"
                  value={deliveryZoneId}
                  onChange={(event) => setDeliveryZoneId(event.target.value)}
                  required
                >
                  {deliveryZones.map((zone) => (
                    <option key={zone.id} value={zone.id}>
                      {zone.name} · {formatNaira(zone.feeKobo)}
                    </option>
                  ))}
                </select>
                <p className="mt-1 text-[11px] leading-4 text-ink/45">
                  Flat fee for this zone. One payment covers the food, platform fee and delivery.
                </p>
              </div>
              {savedSpots.length > 0 ? (
                <div>
                  <label className="label" htmlFor="saved-spot">
                    Use a saved spot
                  </label>
                  <select
                    id="saved-spot"
                    className="field"
                    defaultValue=""
                    onChange={(event) => {
                      const spot = savedSpots.find(
                        (row) => row.id === event.target.value
                      );
                      if (spot) {
                        setDeliveryLandmark(
                          `${spot.hall}, ${spot.detail}`.slice(0, 160)
                        );
                      }
                    }}
                  >
                    <option value="">Choose one (optional)</option>
                    {savedSpots.map((spot) => (
                      <option key={spot.id} value={spot.id}>
                        {spot.label} · {spot.hall}
                      </option>
                    ))}
                  </select>
                </div>
              ) : null}
              <div>
                <label className="label" htmlFor="delivery-landmark">
                  Where should the rider meet you?
                </label>
                <input
                  id="delivery-landmark"
                  className="field"
                  value={deliveryLandmark}
                  onChange={(event) =>
                    setDeliveryLandmark(event.target.value.slice(0, 160))
                  }
                  placeholder="e.g. Moremi Hall, Block C, Room 12"
                  required
                  minLength={3}
                  maxLength={160}
                />
                <p className="mt-1 text-[11px] leading-4 text-ink/45">
                  Hall, block, room or a landmark the rider can find. Add your phone above so the rider can call.
                </p>
              </div>
            </div>
          ) : null}

          <fieldset>
            <legend className="label">When do you want it?</legend>
            <div className="grid grid-cols-2 gap-2">
              {pickupOptions.map((option) => (
                <label
                  key={option.value}
                  className={`cursor-pointer rounded-xl border px-3 py-2.5 text-left transition ${
                    pickupChoice === option.value
                      ? "border-forest bg-forest text-paper"
                      : "border-ink/15 bg-white/70 text-ink/70 hover:border-forest/40"
                  }`}
                >
                  <input
                    type="radio"
                    name="pickup"
                    className="sr-only"
                    checked={pickupChoice === option.value}
                    onChange={() => setPickupChoice(option.value)}
                  />
                  <span className="block text-sm font-semibold">{option.title}</span>
                  <span
                    className={`mt-0.5 block text-[11px] ${
                      pickupChoice === option.value ? "text-paper/70" : "text-ink/45"
                    }`}
                  >
                    {option.hint}
                  </span>
                </label>
              ))}
            </div>
            <p className="mt-1.5 text-[11px] leading-4 text-ink/40">
              {pickupChoice === "ASAP"
                ? `ASAP means we fire your order as soon as payment is verified, usually ready in about ${vendor.prepMinutes} minutes.`
                : etaLabel
                  ? `Estimated ready around ${etaLabel}. The kitchen still confirms within 10 minutes of payment.`
                  : "Tell the counter your code when you arrive, we'll keep it warm for about 30 minutes after it's marked ready."}
            </p>
          </fieldset>

          <div>
            <label className="label" htmlFor="customer-email">
              Email (for order updates)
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

          {fulfilment === "PICKUP" ? (
          <div>
            <label className="flex cursor-pointer items-center gap-2 text-sm text-ink/70">
              <input
                type="checkbox"
                checked={someoneElse}
                onChange={(event) => setSomeoneElse(event.target.checked)}
              />
              Someone else is collecting this
            </label>
            {someoneElse ? (
              <input
                className="field mt-2"
                value={collectorName}
                onChange={(event) => setCollectorName(event.target.value.slice(0, 60))}
                placeholder="Their name, e.g. Tunde"
                minLength={2}
                maxLength={60}
                required
                aria-label="Name of the person collecting"
              />
            ) : null}
          </div>
          ) : null}

          <div>
            <label className="label" htmlFor="special-instructions">
              Anything the kitchen should know?
            </label>
            <textarea
              id="special-instructions"
              className="field min-h-[72px] resize-y"
              value={specialInstructions}
              onChange={(event) =>
                setSpecialInstructions(event.target.value.slice(0, 240))
              }
              placeholder="e.g. No pepper please. Pack the protein separately."
              maxLength={240}
            />
            <p className="mt-1 text-right text-[11px] text-ink/35">
              {specialInstructions.length}/240
            </p>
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
              ? "Opening secure Novac checkout..."
              : vendor.isOpen
                ? `Pay ${formatNaira(totalKobo)}`
                : "Kitchen closed"}
          </button>
          {checkoutUrl && showFallback ? (
            <a
              href={checkoutUrl}
              className="btn-ghost w-full no-underline"
            >
              Checkout not opening? Tap here
            </a>
          ) : null}
          <p className="text-center text-[11px] leading-5 text-ink/40">
            You will pay on Novac checkout. Your kitchen ticket is created only
            after Novac Verify confirms the payment.
          </p>
        </form>
      </aside>
      </div>

      {handoff ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-paper/95 px-5 py-8 backdrop-blur-sm"
          role="status"
          aria-live="polite"
        >
          <div className="w-full max-w-sm rounded-3xl border border-ink/10 bg-white p-6 shadow-2xl">
            <div className="flex items-center gap-3">
              <span
                className="h-5 w-5 animate-spin rounded-full border-2 border-forest/15 border-t-forest"
                aria-hidden="true"
              />
              <p className="text-sm font-semibold text-forest">
                {checkoutUrl
                  ? "Opening Novac checkout"
                  : "Creating your order"}
              </p>
            </div>
            <p className="mt-3 text-xs leading-6 text-ink/60">
              {checkoutUrl
                ? "Your order is saved. Novac's secure page can take a few seconds to appear. Stay on this screen and do not close the tab."
                : "Saving your order and holding today's prices. This usually takes about a second."}
            </p>
            <dl className="mt-4 space-y-2 rounded-2xl bg-ink/5 p-3 text-xs">
              <div className="flex items-center justify-between gap-3">
                <dt className="text-ink/50">{transport ? "Route" : "Kitchen"}</dt>
                <dd className="font-semibold text-forest">{vendor.name}</dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-ink/50">Total</dt>
                <dd className="font-mono font-semibold text-forest">
                  {formatNaira(totalKobo)}
                </dd>
              </div>
              {pendingReference ? (
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-ink/50">Reference</dt>
                  <dd className="font-mono text-[11px] text-forest">
                    {pendingReference}
                  </dd>
                </div>
              ) : null}
            </dl>
            {checkoutUrl && showFallback ? (
              <a
                href={checkoutUrl}
                className="btn-primary mt-4 w-full no-underline"
              >
                Open checkout now
              </a>
            ) : null}
            <p className="mt-4 border-t border-ink/10 pt-3 text-[11px] leading-5 text-ink/40">
              Your {transport ? "ticket" : "kitchen ticket"} is created only
              after Novac Verify confirms the payment. If the page seems stuck,
              give it up to 15 seconds before retrying.
            </p>
          </div>
        </div>
      ) : null}
    </>
  );
}
