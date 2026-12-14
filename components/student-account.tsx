"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { formatNaira } from "@/lib/money";
import { ORDER_STATUS_LABELS } from "@/lib/order-status";
import { formatDateTimeLagos } from "@/lib/time";
import type {
  StudentDashboard,
  StudentOrderView,
} from "@/lib/student-account";

function statusTone(status: string): string {
  if (["PAID", "ACCEPTED", "READY"].includes(status)) {
    return "border-leaf/35 bg-leaf/10 text-forest";
  }
  if (["REJECTED", "REFUNDED", "PAYMENT_FAILED", "ABANDONED"].includes(status)) {
    return "border-clay/30 bg-clay/10 text-clay";
  }
  if (status === "AWAITING_PAYMENT") {
    return "border-gold/40 bg-gold/10 text-[#7c5c1d]";
  }
  return "border-ink/15 bg-ink/5 text-ink/55";
}

function OrderItems({ order }: { order: StudentOrderView }) {
  const summary = order.items
    .map((item) => `${item.quantity} × ${item.name}`)
    .join(", ");
  return (
    <p className="mt-1 text-xs leading-5 text-ink/55">
      {summary || "Items no longer available"}
    </p>
  );
}

function ActiveOrderCard({ order }: { order: StudentOrderView }) {
  return (
    <article className="rounded-2xl border border-ink/10 bg-white/65 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-sm font-semibold text-forest">{order.vendor.name}</p>
          <p className="mt-0.5 font-mono text-[11px] text-ink/40">
            {order.reference}
          </p>
        </div>
        <span className={`pill ${statusTone(order.status)}`}>
          {ORDER_STATUS_LABELS[order.status]}
        </span>
      </div>
      <OrderItems order={order} />
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-ink/50">
        <span>
          {formatNaira(order.totalKobo)} · {formatDateTimeLagos(order.createdAt)}
        </span>
        <div className="flex items-center gap-2">
          {order.status === "READY" ? (
            <span className="rounded-lg bg-forest px-2 py-1 font-mono text-[11px] text-paper">
              {order.pickupCode}
            </span>
          ) : null}
          <Link
            href={`/o/${order.reference}`}
            className="btn-ghost btn-small no-underline"
          >
            {order.status === "AWAITING_PAYMENT"
              ? "Continue payment"
              : "Track order"}
          </Link>
        </div>
      </div>
    </article>
  );
}

function PastOrderCard({ order }: { order: StudentOrderView }) {
  return (
    <article className="rounded-2xl border border-ink/10 bg-white/65 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-sm font-semibold text-forest">{order.vendor.name}</p>
          <p className="mt-0.5 font-mono text-[11px] text-ink/40">
            {order.reference}
          </p>
        </div>
        <span className={`pill ${statusTone(order.status)}`}>
          {ORDER_STATUS_LABELS[order.status]}
        </span>
      </div>
      <OrderItems order={order} />
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-xs text-ink/50">
        <span>
          {formatNaira(order.totalKobo)} · {formatDateTimeLagos(order.createdAt)}
          {order.ratingStars
            ? ` · ${"★".repeat(order.ratingStars)}`
            : order.status === "COLLECTED"
              ? " · Not rated yet"
              : ""}
        </span>
        <div className="flex flex-wrap items-center gap-2">
          {order.status === "COLLECTED" && !order.ratingStars ? (
            <Link
              href={`/o/${order.reference}`}
              className="btn-ghost btn-small no-underline"
            >
              Rate
            </Link>
          ) : null}
          <Link
            href={`/v/${order.vendor.slug}?reorder=${order.id}`}
            className="btn-primary btn-small no-underline"
          >
            Reorder
          </Link>
        </div>
      </div>
    </article>
  );
}

export function StudentAccount({
  initialDashboard,
}: {
  initialDashboard: StudentDashboard;
}) {
  const [dashboard, setDashboard] = useState(initialDashboard);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(initialDashboard.student.name);
  const [email, setEmail] = useState(initialDashboard.student.email ?? "");
  const [spotLabel, setSpotLabel] = useState("");
  const [spotHall, setSpotHall] = useState("");
  const [spotDetail, setSpotDetail] = useState("");

  const hasActive = dashboard.activeOrders.length > 0;

  const refresh = useCallback(async () => {
    const response = await fetch("/api/student/me", { cache: "no-store" }).catch(
      () => null
    );
    if (!response) return;
    if (response.status === 401) {
      window.location.assign("/me/login?next=/me");
      return;
    }
    if (!response.ok) return;
    const next = (await response.json().catch(() => null)) as StudentDashboard | null;
    if (next) setDashboard(next);
  }, []);

  useEffect(() => {
    if (!hasActive) return;
    const interval = window.setInterval(() => void refresh(), 12_000);
    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [hasActive, refresh]);

  async function signOut() {
    setBusy(true);
    await fetch("/api/student/logout", { method: "POST" }).catch(() => null);
    window.location.assign("/");
  }

  async function saveProfile(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/student/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, email: email.trim() || "" }),
      });
      const body = (await response.json().catch(() => ({}))) as {
        error?: string;
        student?: StudentDashboard["student"];
      };
      if (!response.ok || !body.student) {
        setError(body.error ?? "Could not save your details.");
        return;
      }
      setDashboard((current) => ({ ...current, student: body.student! }));
      setEditing(false);
      setNotice("Details saved. They will prefill your next checkout.");
    } catch {
      setError("Network error while saving your details.");
    } finally {
      setBusy(false);
    }
  }

  async function addSpot(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/student/spots", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ label: spotLabel, hall: spotHall, detail: spotDetail }),
      });
      const body = (await response.json().catch(() => ({}))) as {
        error?: string;
        spot?: StudentDashboard["spots"][number];
      };
      if (!response.ok || !body.spot) {
        setError(body.error ?? "Could not save that spot.");
        return;
      }
      setDashboard((current) => ({
        ...current,
        spots: [...current.spots, body.spot!],
      }));
      setSpotLabel("");
      setSpotHall("");
      setSpotDetail("");
      setNotice("Delivery spot saved.");
    } catch {
      setError("Network error while saving the spot.");
    } finally {
      setBusy(false);
    }
  }

  async function removeSpot(id: string) {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/student/spots/${id}`, { method: "DELETE" });
      if (!response.ok) {
        setError("Could not remove that spot.");
        return;
      }
      setDashboard((current) => ({
        ...current,
        spots: current.spots.filter((spot) => spot.id !== id),
      }));
      setNotice("Spot removed.");
    } catch {
      setError("Network error while removing the spot.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="shell py-8 sm:py-12">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="eyebrow">My account</p>
          <h1 className="mt-2 text-3xl text-forest sm:text-4xl">
            {dashboard.student.name}
          </h1>
          <p className="mt-1 font-mono text-xs text-ink/45">
            {dashboard.student.phone}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link href="/" className="btn-ghost btn-small no-underline">
            Browse kitchens
          </Link>
          <button
            type="button"
            className="btn-ghost btn-small"
            onClick={() => void signOut()}
            disabled={busy}
          >
            Sign out
          </button>
        </div>
      </div>

      {notice ? (
        <p className="mt-4 rounded-xl border border-leaf/30 bg-leaf/5 p-3 text-xs text-forest">
          {notice}
        </p>
      ) : null}
      {error ? (
        <p className="mt-4 rounded-xl border border-clay/30 bg-clay/5 p-3 text-xs text-clay">
          {error}
        </p>
      ) : null}

      <div className="mt-8 grid gap-8 lg:grid-cols-[1.5fr_1fr] lg:items-start">
        <div className="space-y-8">
          <section>
            <div className="flex items-end justify-between gap-3">
              <div>
                <h2 className="text-xl text-forest">Active orders</h2>
                <p className="mt-1 text-xs text-ink/45">
                  This list refreshes itself while an order is open.
                </p>
              </div>
              <span className="text-[11px] text-ink/40">
                {dashboard.activeOrders.length} open
              </span>
            </div>
            <div className="mt-4 space-y-3">
              {dashboard.activeOrders.map((order) => (
                <ActiveOrderCard key={order.id} order={order} />
              ))}
              {dashboard.activeOrders.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-ink/15 p-5 text-sm text-ink/50">
                  No active orders. Pick a kitchen and order ahead.
                </div>
              ) : null}
            </div>
          </section>

          <section>
            <h2 className="text-xl text-forest">Past orders</h2>
            <p className="mt-1 text-xs text-ink/45">
              Reorder rebuilds the cart at today&apos;s prices and availability.
            </p>
            <div className="mt-4 space-y-3">
              {dashboard.pastOrders.map((order) => (
                <PastOrderCard key={order.id} order={order} />
              ))}
              {dashboard.pastOrders.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-ink/15 p-5 text-sm text-ink/50">
                  Nothing here yet. Past and cancelled orders will appear here.
                </div>
              ) : null}
            </div>
          </section>
        </div>

        <aside className="space-y-5">
          <section className="card p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg text-forest">Saved details</h2>
                <p className="mt-1 text-xs leading-5 text-ink/45">
                  These prefill checkout. Your phone number is also your sign-in.
                </p>
              </div>
              <button
                type="button"
                className="btn-ghost btn-small"
                onClick={() => setEditing((value) => !value)}
              >
                {editing ? "Cancel" : "Edit"}
              </button>
            </div>

            {editing ? (
              <form onSubmit={saveProfile} className="mt-4 space-y-3">
                <div>
                  <label className="label" htmlFor="account-name">
                    Name
                  </label>
                  <input
                    id="account-name"
                    className="field"
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    required
                    minLength={2}
                    maxLength={80}
                  />
                </div>
                <div>
                  <label className="label" htmlFor="account-email">
                    Email (optional)
                  </label>
                  <input
                    id="account-email"
                    className="field"
                    type="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    maxLength={140}
                    placeholder="you@oauife.edu.ng"
                  />
                </div>
                <button type="submit" className="btn-primary w-full" disabled={busy}>
                  {busy ? "Saving..." : "Save details"}
                </button>
              </form>
            ) : (
              <dl className="mt-4 space-y-2 text-sm">
                <div className="flex justify-between gap-3 border-b border-ink/10 pb-2">
                  <dt className="text-ink/45">Name</dt>
                  <dd className="text-right font-medium text-ink/75">
                    {dashboard.student.name}
                  </dd>
                </div>
                <div className="flex justify-between gap-3 border-b border-ink/10 pb-2">
                  <dt className="text-ink/45">Phone</dt>
                  <dd className="font-mono text-xs text-ink/70">
                    {dashboard.student.phone}
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-ink/45">Email</dt>
                  <dd className="text-right text-xs text-ink/70">
                    {dashboard.student.email ?? "Not set"}
                  </dd>
                </div>
              </dl>
            )}
          </section>

          <section className="card p-5">
            <h2 className="text-lg text-forest">Saved delivery spots</h2>
            <p className="mt-1 text-xs leading-5 text-ink/45">
              Up to 3, for when delivery opens. Add a hall and room, or a
              landmark a rider can find.
            </p>

            <ul className="mt-4 space-y-2">
              {dashboard.spots.map((spot) => (
                <li
                  key={spot.id}
                  className="rounded-xl border border-ink/10 bg-white/60 p-3 text-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-semibold text-ink/75">{spot.label}</p>
                      <p className="mt-0.5 text-ink/55">
                        {spot.hall} · {spot.detail}
                      </p>
                    </div>
                    <button
                      type="button"
                      className="text-[11px] font-semibold text-clay hover:underline"
                      onClick={() => void removeSpot(spot.id)}
                      disabled={busy}
                    >
                      Remove
                    </button>
                  </div>
                </li>
              ))}
              {dashboard.spots.length === 0 ? (
                <li className="text-xs text-ink/40">No saved spots yet.</li>
              ) : null}
            </ul>

            {dashboard.spots.length < 3 ? (
              <form onSubmit={addSpot} className="mt-4 space-y-3">
                <div>
                  <label className="label" htmlFor="spot-label">
                    Label
                  </label>
                  <input
                    id="spot-label"
                    className="field"
                    value={spotLabel}
                    onChange={(event) => setSpotLabel(event.target.value)}
                    placeholder="My hostel"
                    required
                    minLength={2}
                    maxLength={40}
                  />
                </div>
                <div>
                  <label className="label" htmlFor="spot-hall">
                    Hall or area
                  </label>
                  <input
                    id="spot-hall"
                    className="field"
                    value={spotHall}
                    onChange={(event) => setSpotHall(event.target.value)}
                    placeholder="Moremi Hall"
                    required
                    minLength={2}
                    maxLength={80}
                  />
                </div>
                <div>
                  <label className="label" htmlFor="spot-detail">
                    Block, room or landmark
                  </label>
                  <input
                    id="spot-detail"
                    className="field"
                    value={spotDetail}
                    onChange={(event) => setSpotDetail(event.target.value)}
                    placeholder="Block C, Room 12"
                    required
                    minLength={2}
                    maxLength={100}
                  />
                </div>
                <button type="submit" className="btn-ghost w-full" disabled={busy}>
                  {busy ? "Saving..." : "Save spot"}
                </button>
              </form>
            ) : (
              <p className="mt-4 text-[11px] text-ink/40">
                Three spots saved, the maximum. Remove one to add another.
              </p>
            )}
          </section>
        </aside>
      </div>

    </div>
  );
}
