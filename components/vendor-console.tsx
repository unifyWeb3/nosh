"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { formatNaira } from "@/lib/money";
import {
  AUTO_REJECT_AFTER_MS,
  acceptanceUrgency,
  collectionWindow,
  formatCountdown,
  formatMinutesOfDay,
  isWithinOpeningHours,
} from "@/lib/order-policy";
import { formatDateTimeLagos, formatTimeLagos, relativeFromNow } from "@/lib/time";
import { formatAcceptDuration } from "@/lib/vendor-insights";
import type { OrderView } from "@/components/order-tracker";

interface VendorSummary {
  id: string;
  slug: string;
  name: string;
  isOpen: boolean;
}

interface DashboardData {
  vendor: {
    id: string;
    slug: string;
    name: string;
    kind?: "KITCHEN" | "TRANSPORT";
    location: string;
    isOpen: boolean;
    prepMinutes: number;
    opensAtMinutes: number | null;
    closesAtMinutes: number | null;
    hasPayoutDetails: boolean;
  };
  stats: {
    todayTakingsKobo: number;
    todayCollectedCount: number;
    unpaidCollectedKobo: number;
    todayOrderCount: number;
    todayOrderValueKobo: number;
    averageOrderKobo: number;
    averageAcceptSeconds: number | null;
    yesterdayTakingsKobo: number;
    takingsChangePct: number | null;
    ratingAverage: number | null;
    ratingCount: number;
  };
  staff: { name: string; role: string };
  kitchens: Array<{ id: string; slug: string; name: string }>;
  orders: OrderView[];
  payouts: Array<{
    id: string;
    reference: string;
    amountKobo: number;
    status: string;
    orderCount: number;
    createdAt: string;
    completedAt: string | null;
    failureReason: string | null;
  }>;
}

const ACTIVE = new Set([
  "PAID",
  "ACCEPTED",
  "READY",
  "ASSIGNED",
  "PICKED_UP",
]);

function playNewOrderChime() {
  try {
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!Ctor) return;
    const context = new Ctor();
    const notes = [660, 880, 1046];
    notes.forEach((frequency, index) => {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = "sine";
      oscillator.frequency.value = frequency;
      const start = context.currentTime + index * 0.12;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.16, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.18);
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start(start);
      oscillator.stop(start + 0.2);
    });
    window.setTimeout(() => void context.close().catch(() => undefined), 900);
  } catch {
    // Sound is an enhancement; the visual state still updates.
  }
}

function playUrgencyChime(level: "warn" | "critical") {
  try {
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!Ctor) return;
    const context = new Ctor();
    const notes = level === "critical" ? [1046, 784, 1046] : [740, 988];
    const spacing = level === "critical" ? 0.16 : 0.2;
    notes.forEach((frequency, index) => {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = level === "critical" ? "square" : "sine";
      oscillator.frequency.value = frequency;
      const start = context.currentTime + index * spacing;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(
        level === "critical" ? 0.12 : 0.08,
        start + 0.02
      );
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.16);
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start(start);
      oscillator.stop(start + 0.18);
    });
    window.setTimeout(() => void context.close().catch(() => undefined), 1200);
  } catch {
    // Sound is an enhancement; the countdown still escalates visually.
  }
}

export function VendorConsole() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [sessionExpired, setSessionExpired] = useState(false);
  const [soundOn, setSoundOn] = useState(true);
  const [newOrderIds, setNewOrderIds] = useState<Set<string>>(new Set());
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [collectCode, setCollectCode] = useState("");
  const [collectMessage, setCollectMessage] = useState<string | null>(null);
  const [collecting, setCollecting] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  const seenPaid = useRef<Set<string> | null>(null);
  const alertedUrgency = useRef<Set<string>>(new Set());
  const soundRef = useRef(soundOn);
  soundRef.current = soundOn;

  const applyData = useCallback((next: DashboardData) => {
    setData(next);
    const paid = next.orders.filter((order) => order.status === "PAID");
    if (seenPaid.current === null) {
      seenPaid.current = new Set(paid.map((order) => order.id));
      return;
    }
    const fresh = paid.filter((order) => !seenPaid.current?.has(order.id));
    paid.forEach((order) => seenPaid.current?.add(order.id));
    if (fresh.length > 0) {
      setNewOrderIds(new Set(fresh.map((order) => order.id)));
      if (soundRef.current) playNewOrderChime();
    }
  }, []);

  const load = useCallback(
    async (showSpinner = false) => {
      if (showSpinner) setLoading(true);
      try {
        const response = await fetch("/api/vendor/dashboard", {
          cache: "no-store",
        });
        if (response.status === 401) {
          window.location.assign("/vendor/login");
          return;
        }
        if (!response.ok) return;
        const payload = (await response.json()) as DashboardData;
        setSessionExpired(false);
        applyData(payload);
      } catch {
        // Leave the last snapshot in place.
      } finally {
        if (showSpinner) setLoading(false);
      }
    },
    [applyData]
  );

  useEffect(() => {
    void load(true);
  }, [load]);

  useEffect(() => {
    if (!data) return;
    const timer = window.setInterval(() => void load(false), 5000);
    return () => window.clearInterval(timer);
  }, [data, load]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  // Chime once when an unaccepted order crosses 5:00 and again at 2:00.
  useEffect(() => {
    if (!data || !soundOn) return;
    let playedThisTick = false;
    for (const order of data.orders) {
      if (order.status !== "PAID" || !order.paidAt) continue;
      const urgency = acceptanceUrgency(order.paidAt, now);
      if (urgency.level === "calm" || urgency.level === "expired") continue;
      const key = `${order.id}:${urgency.level}`;
      if (alertedUrgency.current.has(key)) continue;
      alertedUrgency.current.add(key);
      if (!playedThisTick) {
        playUrgencyChime(urgency.level);
        playedThisTick = true;
      }
    }
  }, [data, now, soundOn]);

  // Once a ticket expires, refresh immediately so the refund state replaces
  // the countdown instead of leaving a 0:00 card on screen. The regular 5s
  // poll still retries the refund if this one request fails.
  const expiryHandled = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!data) return;
    const expired = data.orders.find(
      (order) =>
        order.status === "PAID" &&
        order.paidAt &&
        acceptanceUrgency(order.paidAt, now).expired &&
        !expiryHandled.current.has(order.id)
    );
    if (expired) {
      expiryHandled.current.add(expired.id);
      void load(false);
    }
  }, [data, now, load]);

  async function logout() {
    await fetch("/api/vendor/logout", { method: "POST" }).catch(() => undefined);
    window.location.assign("/vendor/login");
  }

  async function switchKitchen(vendorId: string) {
    if (!data || vendorId === data.vendor.id) return;
    setActionError(null);
    const response = await fetch("/api/vendor/switch", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ vendorId }),
    }).catch(() => null);
    if (!response?.ok) {
      setActionError("Could not switch kitchen. Sign in again.");
      return;
    }
    seenPaid.current = null;
    await load(true);
  }

  async function act(orderId: string, action: "accept" | "ready" | "reject") {
    if (busyOrderId) return;
    let reason: string | undefined;
    if (action === "reject") {
      const confirmed = window.confirm(
        "Reject this order and refund the student in full?"
      );
      if (!confirmed) return;
      reason = "Kitchen rejected the order";
    }
    setBusyOrderId(orderId);
    setActionError(null);
    try {
      const response = await fetch(`/api/vendor/orders/${orderId}/action`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, ...(reason ? { reason } : {}) }),
      });
      const payload = (await response.json().catch(() => ({}))) as {
        error?: string;
        refund?: { simulated?: boolean };
      };
      if (!response.ok) {
        setActionError(payload.error ?? "The action failed.");
        return;
      }
      setNewOrderIds((current) => {
        const next = new Set(current);
        next.delete(orderId);
        return next;
      });
      await load(false);
      if (payload.refund?.simulated) {
        setActionError(
          "Refund recorded as SIMULATED, Novac refused it in test mode."
        );
      }
    } catch {
      setActionError("Network error. Try again.");
    } finally {
      setBusyOrderId(null);
    }
  }

  async function toggleOpen() {
    if (!data) return;
    const next = !data.vendor.isOpen;
    setData({ ...data, vendor: { ...data.vendor, isOpen: next } });
    const response = await fetch("/api/vendor/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isOpen: next }),
    }).catch(() => null);
    if (!response?.ok) {
      setActionError("Could not change open state.");
      await load(false);
    }
  }

  async function collect(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (collecting) return;
    setCollecting(true);
    setCollectMessage(null);
    try {
      const response = await fetch("/api/vendor/collect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: collectCode }),
      });
      const payload = (await response.json().catch(() => ({}))) as {
        error?: string;
        order?: OrderView;
      };
      if (!response.ok || !payload.order) {
        setCollectMessage(payload.error ?? "That code did not match a ready order.");
        return;
      }
      setCollectMessage(
        payload.order.vendor.kind === "TRANSPORT"
          ? `Boarded ${payload.order.pickupCode} · ${formatNaira(payload.order.totalKobo)} ticket for ${payload.order.customer.name}.`
          : `Collected ${payload.order.pickupCode} · ${formatNaira(payload.order.totalKobo)} order for ${payload.order.customer.name}.`
      );
      setCollectCode("");
      await load(false);
    } catch {
      setCollectMessage("Network error. Try again.");
    } finally {
      setCollecting(false);
    }
  }

  const grouped = useMemo(() => {
    const orders = data?.orders ?? [];
    return {
      paid: orders.filter((order) => order.status === "PAID"),
      accepted: orders.filter((order) => order.status === "ACCEPTED"),
      ready: orders.filter(
        (order) =>
          order.status === "READY" ||
          order.status === "ASSIGNED" ||
          order.status === "PICKED_UP"
      ),
      done: orders.filter((order) => !ACTIVE.has(order.status)),
    };
  }, [data]);

  const oldestPaid = useMemo(() => {
    return grouped.paid
      .filter((order): order is OrderView & { paidAt: string } => Boolean(order.paidAt))
      .sort(
        (a, b) => new Date(a.paidAt).getTime() - new Date(b.paidAt).getTime()
      )[0];
  }, [grouped.paid]);

  const oldestUrgency = oldestPaid
    ? acceptanceUrgency(oldestPaid.paidAt, now)
    : null;

  const ticketMode = data?.vendor.kind === "TRANSPORT";

  if (!data) {
    return (
      <div className="shell flex min-h-[60vh] items-center py-12">
        <div className="card mx-auto w-full max-w-md p-6 text-center">
          <p className="eyebrow">Vendor console</p>
          <h1 className="mt-2 text-2xl text-forest">Opening your kitchen</h1>
          <p className="mt-2 text-sm text-ink/55">
            Loading the latest tickets. If this does not clear, sign in again.
          </p>
          <Link href="/vendor/login" className="btn-ghost mt-5 inline-flex no-underline">
            Go to sign in
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="shell py-8">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-ink/10 pb-6">
        <div>
          <p className="eyebrow">Vendor console</p>
          <h1 className="mt-1 text-3xl text-forest">{data.vendor.name}</h1>
          <p className="mt-1 text-sm text-ink/50">
            {data.staff.name} · {data.vendor.location}
            {data.stats.ratingCount > 0 && data.stats.ratingAverage !== null ? (
              <>
                {" "}·{" "}
                <span className="font-semibold text-forest">
                  ★ {data.stats.ratingAverage.toFixed(1)}
                </span>{" "}
                ({data.stats.ratingCount} rating
                {data.stats.ratingCount === 1 ? "" : "s"})
              </>
            ) : null}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {data.kitchens.length > 1 ? (
            <label className="flex items-center gap-2 text-xs text-ink/50">
              <span className="sr-only">Switch kitchen</span>
              <select
                className="field w-auto py-1 text-xs"
                value={data.vendor.id}
                onChange={(event) => void switchKitchen(event.target.value)}
              >
                {data.kitchens.map((kitchen) => (
                  <option key={kitchen.id} value={kitchen.id}>
                    {kitchen.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <span className="pill border-leaf/30 bg-leaf/10 text-forest">
            <span className="h-1.5 w-1.5 rounded-full bg-leaf live-dot" />
            Polling every 5s
          </span>
          <button
            type="button"
            onClick={() => setSoundOn((value) => !value)}
            className="btn-ghost btn-small"
            aria-pressed={soundOn}
          >
            {soundOn ? "Sound on" : "Sound off"}
          </button>
          <button type="button" onClick={toggleOpen} className="btn-ghost btn-small">
            {data.vendor.isOpen ? "Close kitchen" : "Open kitchen"}
          </button>
          <button type="button" onClick={logout} className="btn-ghost btn-small">
            Sign out
          </button>
        </div>
      </div>

      {!data.vendor.isOpen ? (
        <div className="mt-5 rounded-xl border border-clay/25 bg-clay/5 p-3 text-xs text-clay">
          Your kitchen is closed. Students can see the menu but cannot place
          orders.
        </div>
      ) : null}
      {data.vendor.isOpen &&
      !isWithinOpeningHours(
        data.vendor.opensAtMinutes,
        data.vendor.closesAtMinutes,
        new Date(now)
      ) ? (
        <div className="mt-5 rounded-xl border border-clay/25 bg-clay/5 p-3 text-xs text-clay">
          Outside your opening hours (
          {formatMinutesOfDay(data.vendor.opensAtMinutes ?? 0)} to{" "}
          {formatMinutesOfDay(data.vendor.closesAtMinutes ?? 0)}). Students
          cannot place new orders until you reopen.
        </div>
      ) : null}
      {!data.vendor.hasPayoutDetails ? (
        <div className="mt-5 rounded-xl border border-gold/35 bg-gold/10 p-3 text-xs text-[#7c5c1d]">
          No payout bank details on file. Ask the admin to add them before the
          next settlement.
        </div>
      ) : null}
      {actionError ? (
        <div className="mt-5 flex items-start justify-between gap-4 rounded-xl border border-clay/30 bg-clay/5 p-3 text-xs text-clay">
          <p>{actionError}</p>
          <button
            type="button"
            onClick={() => setActionError(null)}
            className="font-semibold"
          >
            Dismiss
          </button>
        </div>
      ) : null}

      {oldestPaid && oldestUrgency ? (
        <div
          className={`mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4 ${
            oldestUrgency.level === "calm"
              ? "border-leaf/25 bg-leaf/5 text-forest"
              : oldestUrgency.level === "warn"
                ? "border-gold/40 bg-gold/10 text-[#7c5c1d]"
                : "border-clay/35 bg-clay/5 text-clay"
          }`}
        >
          <div>
            <p className="text-sm font-semibold">
              {grouped.paid.length} paid order
              {grouped.paid.length === 1 ? "" : "s"} waiting for acceptance
            </p>
            <p className="mt-1 text-xs leading-5 opacity-80">
              Oldest ({oldestPaid.reference}) auto-refunds in{" "}
              <span className="font-mono text-sm font-bold tabular-nums">
                {formatCountdown(oldestUrgency.remainingMs)}
              </span>{" "}
              if nobody accepts it.
            </p>
          </div>
          <a href="#new-orders" className="btn-primary btn-small no-underline">
            Review new orders
          </a>
        </div>
      ) : null}

      <div className="mt-6 grid gap-4 sm:grid-cols-3">
        <div className="card p-5">
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-ink/45">
            Today · collected
          </p>
          <p className="mt-2 font-display text-3xl text-forest">
            {formatNaira(data.stats.todayTakingsKobo)}
          </p>
          <p className="mt-1 text-xs text-ink/45">
            {data.stats.todayCollectedCount} order
            {data.stats.todayCollectedCount === 1 ? "" : "s"} · subtotal only
          </p>
          <p
            className={`mt-1 text-[11px] font-medium ${
              data.stats.takingsChangePct === null
                ? "text-ink/40"
                : data.stats.takingsChangePct >= 0
                  ? "text-forest"
                  : "text-clay"
            }`}
          >
            {data.stats.takingsChangePct === null
              ? data.stats.todayTakingsKobo > 0
                ? "First collection today"
                : "No collections yet"
              : `${data.stats.takingsChangePct >= 0 ? "▲" : "▼"} ${Math.abs(
                  data.stats.takingsChangePct
                )}% vs same time yesterday`}
          </p>
        </div>
        <div className="card p-5">
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-ink/45">
            Awaiting payout
          </p>
          <p className="mt-2 font-display text-3xl text-forest">
            {formatNaira(data.stats.unpaidCollectedKobo)}
          </p>
          <p className="mt-1 text-xs text-ink/45">
            Collected, ready for the next settlement batch
          </p>
        </div>
        <div className="card p-5">
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-ink/45">
            In the kitchen
          </p>
          <p className="mt-2 font-display text-3xl text-forest">
            {grouped.paid.length + grouped.accepted.length + grouped.ready.length}
          </p>
          <p className="mt-1 text-xs text-ink/45">
            {grouped.paid.length} new · {grouped.accepted.length} cooking ·{" "}
            {grouped.ready.length} ready
          </p>
        </div>
      </div>

      <div className="mt-4 grid gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-ink/10 bg-white/50 p-4">
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-ink/45">
            Paid orders today
          </p>
          <p className="mt-1 font-display text-2xl text-forest">
            {data.stats.todayOrderCount}
          </p>
          <p className="mt-0.5 text-[11px] text-ink/45">
            {formatNaira(data.stats.todayOrderValueKobo)} paid ·{" "}
            {data.stats.todayCollectedCount} collected
          </p>
        </div>
        <div className="rounded-xl border border-ink/10 bg-white/50 p-4">
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-ink/45">
            Average order
          </p>
          <p className="mt-1 font-display text-2xl text-forest">
            {formatNaira(data.stats.averageOrderKobo)}
          </p>
          <p className="mt-0.5 text-[11px] text-ink/45">
            Paid orders today, before the platform fee
          </p>
        </div>
        <div className="rounded-xl border border-ink/10 bg-white/50 p-4">
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-ink/45">
            Average accept time
          </p>
          <p
            className={`mt-1 font-display text-2xl ${
              data.stats.averageAcceptSeconds === null
                ? "text-forest"
                : data.stats.averageAcceptSeconds > 300
                  ? "text-clay"
                  : "text-forest"
            }`}
          >
            {formatAcceptDuration(data.stats.averageAcceptSeconds)}
          </p>
          <p className="mt-0.5 text-[11px] text-ink/45">
            {data.stats.averageAcceptSeconds === null
              ? "No accepted orders yet today"
              : data.stats.averageAcceptSeconds > 300
                ? "Above 5 min, keep it under 2"
                : "From payment to Accept"}
          </p>
        </div>
      </div>

      <form
        onSubmit={collect}
        className="card mt-6 flex flex-wrap items-end gap-4 p-5"
      >
        <div className="min-w-[180px] flex-1">
          <label className="label" htmlFor="collect-code">
            {ticketMode ? "Scan or enter ticket" : "Collect a pickup order"}
          </label>
          <input
            id="collect-code"
            className="field font-mono text-lg uppercase tracking-[0.3em]"
            value={collectCode}
            onChange={(event) =>
              setCollectCode(
                event.target.value.toUpperCase().replace(/[^0-9A-Z]/g, "").slice(0, 6)
              )
            }
            placeholder="7KD9AM"
            maxLength={6}
            autoComplete="off"
          />
        </div>
        <button
          type="submit"
          className="btn-primary"
          disabled={collecting || collectCode.length !== 6}
        >
          {collecting ? "Checking…" : ticketMode ? "Board passenger" : "Collect order"}
        </button>
        <p className="w-full text-[11px] leading-4 text-ink/40">
          {ticketMode
            ? "Enter the six-character ticket code. Each ticket works once and marks the passenger as boarded."
            : "Pickup orders only. Delivery orders are completed by the rider with the student's delivery code."}
        </p>
        {collectMessage ? (
          <p className="w-full text-xs text-ink/60">{collectMessage}</p>
        ) : null}
      </form>

      {ticketMode ? (
        <div className="mt-8">
          <OrderColumn
            title="Valid tickets · not yet boarded"
            accent="border-leaf/30"
            orders={grouped.accepted}
            empty="No unused tickets right now."
            busyOrderId={busyOrderId}
            onAction={act}
            timeField="acceptedAt"
            ticketMode
          />
        </div>
      ) : (
      <div className="mt-8 grid gap-6 lg:grid-cols-3">
        <OrderColumn
          id="new-orders"
          title="New · accept within 10 min"
          accent="border-gold/40"
          orders={grouped.paid}
          empty="No paid orders waiting."
          newOrderIds={newOrderIds}
          busyOrderId={busyOrderId}
          onAction={act}
          timeField="paidAt"
          now={now}
        />
        <OrderColumn
          title="Cooking"
          accent="border-leaf/30"
          orders={grouped.accepted}
          empty="Nothing on the fire."
          busyOrderId={busyOrderId}
          onAction={act}
          timeField="acceptedAt"
        />
        <OrderColumn
          title="Ready / with rider"
          accent="border-forest/30"
          orders={grouped.ready}
          empty="Nothing waiting at the counter."
          busyOrderId={busyOrderId}
          onAction={act}
          timeField="readyAt"
          now={now}
        />
      </div>
      )}

      <div className="mt-10 grid gap-6 lg:grid-cols-[1.3fr_1fr]">
        <section>
          <div className="flex items-end justify-between">
            <h2 className="text-xl text-forest">Closed today</h2>
            <p className="text-xs text-ink/45">{grouped.done.length} orders</p>
          </div>
          <div className="table-wrap mt-3 bg-white/60">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Order</th>
                  <th>Student</th>
                  <th>Status</th>
                  <th className="text-right">Total</th>
                </tr>
              </thead>
              <tbody>
                {grouped.done.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="text-ink/45">
                      No closed orders yet.
                    </td>
                  </tr>
                ) : (
                  grouped.done.slice(0, 12).map((order) => (
                    <tr key={order.id ?? order.reference}>
                      <td>
                        <Link
                          href={`/o/${order.reference}`}
                          className="font-mono text-xs text-forest"
                        >
                          {order.reference}
                        </Link>
                        <p className="mt-1 text-[11px] text-ink/40">
                          {formatTimeLagos(order.createdAt)}
                        </p>
                      </td>
                      <td>{order.customer.name}</td>
                      <td>
                        <span className="pill border-ink/15 bg-ink/5 text-ink/55">
                          {order.status.toLowerCase()}
                        </span>
                      </td>
                      <td className="text-right font-mono text-xs">
                        {formatNaira(order.totalKobo)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>

        <section>
          <h2 className="text-xl text-forest">Payouts</h2>
          <div className="table-wrap mt-3 bg-white/60">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Batch</th>
                  <th>Status</th>
                  <th className="text-right">Amount</th>
                </tr>
              </thead>
              <tbody>
                {data.payouts.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="text-ink/45">
                      No settlements yet.
                    </td>
                  </tr>
                ) : (
                  data.payouts.map((payout) => (
                    <tr key={payout.id}>
                      <td>
                        <p className="font-mono text-[11px] text-forest">
                          {payout.reference}
                        </p>
                        <p className="mt-1 text-[11px] text-ink/40">
                          {payout.orderCount} order
                          {payout.orderCount === 1 ? "" : "s"} ·{" "}
                          {formatDateTimeLagos(payout.createdAt)}
                        </p>
                      </td>
                      <td>
                        <span
                          className={
                            payout.status === "SUCCESSFUL"
                              ? "pill border-leaf/30 bg-leaf/10 text-forest"
                              : payout.status === "SIMULATED"
                                ? "pill border-gold/40 bg-gold/10 text-[#7c5c1d]"
                                : payout.status === "FAILED"
                                  ? "pill border-clay/30 bg-clay/5 text-clay"
                                  : "pill border-ink/15 bg-ink/5 text-ink/50"
                          }
                        >
                          {payout.status.toLowerCase()}
                        </span>
                        {payout.failureReason ? (
                          <p className="mt-1 max-w-[180px] text-[10px] leading-4 text-ink/40">
                            {payout.failureReason}
                          </p>
                        ) : null}
                      </td>
                      <td className="text-right font-mono text-xs">
                        {formatNaira(payout.amountKobo)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}

function OrderColumn({
  id,
  title,
  accent,
  orders,
  empty,
  newOrderIds,
  busyOrderId,
  onAction,
  timeField,
  now,
  ticketMode = false,
}: {
  ticketMode?: boolean;
  id?: string;
  title: string;
  accent: string;
  orders: OrderView[];
  empty: string;
  newOrderIds?: Set<string>;
  busyOrderId: string | null;
  onAction: (orderId: string, action: "accept" | "ready" | "reject") => void;
  timeField: "paidAt" | "acceptedAt" | "readyAt";
  now?: number;
}) {
  const urgentCount =
    now === undefined
      ? 0
      : orders.filter((order) => {
          if (order.status !== "PAID" || !order.paidAt) return false;
          const level = acceptanceUrgency(order.paidAt, now).level;
          return level === "warn" || level === "critical" || level === "expired";
        }).length;

  return (
    <section
      id={id}
      className={`scroll-mt-24 rounded-2xl border-t-4 ${accent} bg-white/50 p-4`}
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold uppercase tracking-[0.1em] text-ink/60">
          {title}
        </h2>
        <div className="flex items-center gap-2">
          {urgentCount > 0 ? (
            <span className="pill border-clay/30 bg-clay/5 text-clay">
              {urgentCount} urgent
            </span>
          ) : null}
          <span className="rounded-full bg-ink/5 px-2 py-0.5 font-mono text-xs text-ink/50">
            {orders.length}
          </span>
        </div>
      </div>
      <div className="mt-3 space-y-3">
        {orders.length === 0 ? (
          <p className="rounded-xl border border-dashed border-ink/15 p-4 text-xs text-ink/40">
            {empty}
          </p>
        ) : (
          orders.map((order) => {
            const isNew = newOrderIds?.has(order.id);
            const stamp = order[timeField];
            return (
              <article
                key={order.id ?? order.reference}
                className={`rounded-xl border bg-white p-4 ${
                  isNew ? "border-gold shadow-card" : "border-ink/10"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-mono text-xs font-semibold text-forest">
                      {order.reference}
                    </p>
                    <p className="mt-1 text-sm font-medium">{order.customer.name}</p>
                  </div>
                  <div className="text-right">
                    {isNew ? (
                      <span className="pill border-gold/40 bg-gold/15 text-[#7c5c1d]">
                        New
                      </span>
                    ) : null}
                    <p className="mt-1 text-[10px] text-ink/40">
                      {stamp ? relativeFromNow(stamp) : ""}
                    </p>
                  </div>
                </div>

                {order.status === "PAID" && order.paidAt && now !== undefined ? (
                  <AcceptanceCountdown paidAt={order.paidAt} now={now} />
                ) : null}

                <ul className="mt-3 space-y-1 border-y border-dashed border-ink/10 py-2 text-xs">
                  {order.items.map((item, index) => (
                    <li
                      key={`${item.menuItemId}-${item.name}-${index}`}
                      className="flex justify-between gap-3"
                    >
                      <span className="text-ink/70">
                        {item.quantity}× {item.name}
                        {item.modifiers.length > 0 ? (
                          <span className="block text-[11px] text-ink/45">
                            +{" "}
                            {item.modifiers
                              .map((mod) =>
                                mod.priceKobo > 0
                                  ? `${mod.name} (+${formatNaira(mod.priceKobo)})`
                                  : mod.name
                              )
                              .join(", ")}
                          </span>
                        ) : null}
                      </span>
                      <span className="font-mono text-[10px] text-ink/40">
                        {formatNaira(item.priceKobo * item.quantity)}
                      </span>
                    </li>
                  ))}
                </ul>

                {order.fulfilment === "DELIVERY" ? (
                  <p className="mt-2 rounded-lg border-l-4 border-forest/40 bg-forest/5 px-3 py-2 text-xs leading-5 text-forest">
                    <span className="font-semibold">Deliver to:</span>{" "}
                    {[order.deliveryZoneName, order.deliveryLandmark]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                ) : order.collectorName ? (
                  <p className="mt-2 rounded-lg border-l-4 border-leaf/60 bg-leaf/10 px-3 py-2 text-xs leading-5 text-forest">
                    <span className="font-semibold">Collected by:</span>{" "}
                    {order.collectorName}
                  </p>
                ) : null}

                {order.fulfilment === "PICKUP" &&
                order.status === "READY" &&
                order.readyAt &&
                now !== undefined ? (
                  (() => {
                    const window_ = collectionWindow(order.readyAt, now);
                    const minutes = Math.ceil(window_.expiresInMs / 60_000);
                    return (
                      <p
                        className={`mt-2 text-[11px] font-medium ${
                          window_.warmRemainingMs > 0 ? "text-forest" : "text-[#7c5c1d]"
                        }`}
                      >
                        {window_.warmRemainingMs > 0
                          ? "Warm window running"
                          : "Cooling"}
                        {" · "}closes without refund in {Math.max(1, minutes)} min
                      </p>
                    );
                  })()
                ) : order.fulfilment === "DELIVERY" &&
                  order.status === "READY" ? (
                  <p className="mt-2 text-[11px] font-medium text-[#7c5c1d]">
                    Waiting for a rider
                  </p>
                ) : order.fulfilment === "DELIVERY" &&
                  order.status === "ASSIGNED" ? (
                  <p className="mt-2 text-[11px] font-medium text-forest">
                    {order.rider?.name ?? "Rider"} is picking up
                  </p>
                ) : order.fulfilment === "DELIVERY" &&
                  order.status === "PICKED_UP" ? (
                  <p className="mt-2 text-[11px] font-medium text-forest">
                    Picked up by {order.rider?.name ?? "the rider"}
                  </p>
                ) : null}

                {order.fulfilment === "DELIVERY" &&
                (order.status === "READY" || order.status === "ASSIGNED") ? (
                  <div className="mt-2 flex items-center justify-between gap-3 rounded-lg border border-dashed border-forest/25 bg-forest/5 px-3 py-2">
                    <div>
                      <p className="text-[11px] font-semibold text-forest">
                        Rider pickup code
                      </p>
                      <p className="text-[10px] leading-4 text-ink/45">
                        Read this to the rider when they collect the food. The
                        student&apos;s 4-digit delivery code is separate.
                      </p>
                    </div>
                    <p className="shrink-0 font-mono text-sm font-bold tracking-[0.2em] text-forest">
                      {order.pickupCode}
                    </p>
                  </div>
                ) : null}

                {order.specialInstructions ? (
                  <p className="mt-2 rounded-lg border-l-4 border-gold/70 bg-gold/10 px-3 py-2 text-xs leading-5 text-[#7c5c1d]">
                    <span className="font-semibold">Student note:</span> “
                    {order.specialInstructions}”
                  </p>
                ) : null}

                <div className="mt-2 flex items-center justify-between text-[11px] text-ink/45">
                  <span>
                    {order.fulfilment === "DELIVERY"
                      ? `Delivery · ${order.deliveryZoneName ?? "zone"}`
                      : ticketMode
                        ? "Ticket · valid today"
                        : `Pickup ${order.pickupSlot}`}
                  </span>
                  <span className="font-mono">{formatNaira(order.totalKobo)}</span>
                </div>

                <div className="mt-3 flex flex-wrap gap-2">
                  {order.status === "PAID" ? (
                    <>
                      <button
                        type="button"
                        className="btn-primary btn-small"
                        disabled={busyOrderId === order.id}
                        onClick={() => order.id && onAction(order.id, "accept")}
                      >
                        Accept
                      </button>
                      <button
                        type="button"
                        className="btn-ghost btn-small"
                        disabled={busyOrderId === order.id}
                        onClick={() => order.id && onAction(order.id, "reject")}
                      >
                        Reject + refund
                      </button>
                    </>
                  ) : null}
                  {order.status === "ACCEPTED" && !ticketMode ? (
                    <button
                      type="button"
                      className="btn-primary btn-small"
                      disabled={busyOrderId === order.id}
                      onClick={() => order.id && onAction(order.id, "ready")}
                    >
                      Mark ready
                    </button>
                  ) : null}
                  {order.status === "READY" && order.fulfilment === "PICKUP" ? (
                    <p className="rounded-lg bg-forest/5 px-3 py-1.5 font-mono text-sm font-bold tracking-[0.2em] text-forest">
                      {order.pickupCode}
                    </p>
                  ) : null}
                </div>
              </article>
            );
          })
        )}
      </div>
    </section>
  );
}

function AcceptanceCountdown({
  paidAt,
  now,
}: {
  paidAt: string;
  now: number;
}) {
  const urgency = acceptanceUrgency(paidAt, now);
  const progress = Math.max(
    0,
    Math.min(100, (urgency.remainingMs / AUTO_REJECT_AFTER_MS) * 100)
  );
  const tone =
    urgency.level === "calm"
      ? {
          box: "border-ink/10 bg-ink/[0.02] text-ink/60",
          bar: "bg-leaf",
          label: "Time left to accept",
        }
      : urgency.level === "warn"
        ? {
            box: "border-gold/40 bg-gold/10 text-[#7c5c1d]",
            bar: "bg-gold",
            label: "Accept soon",
          }
        : {
            box: "border-clay/35 bg-clay/5 text-clay",
            bar: "bg-clay",
            label: urgency.expired ? "Refunding automatically" : "Accept now",
          };

  return (
    <div className={`mt-3 rounded-lg border px-3 py-2 ${tone.box}`}>
      <div className="flex items-center justify-between gap-2 text-[11px] font-semibold">
        <span className="flex items-center gap-1.5">
          {urgency.level === "critical" || urgency.expired ? (
            <span className="h-1.5 w-1.5 rounded-full bg-clay live-dot" />
          ) : null}
          {tone.label}
        </span>
        <span className="font-mono text-sm tabular-nums">
          {formatCountdown(urgency.remainingMs)}
        </span>
      </div>
      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-ink/10">
        <div
          className={`h-full rounded-full transition-[width] duration-500 ${tone.bar}`}
          style={{ width: `${progress}%` }}
        />
      </div>
    </div>
  );
}
