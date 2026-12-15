"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { formatNaira } from "@/lib/money";
import { formatTimeLagos, relativeFromNow } from "@/lib/time";

interface RiderJob {
  id: string;
  reference: string;
  status: string;
  vendorName: string;
  vendorLocation: string;
  zoneName: string | null;
  landmark: string | null;
  feeKobo: number;
  customerFirstName: string | null;
  customerPhone: string | null;
  specialInstructions: string | null;
  readyAt: string | null;
  assignedAt: string | null;
  pickedUpAt: string | null;
  deliveredAt: string | null;
  minutesToReady: number | null;
  itemCount: number;
}

interface RiderDashboard {
  rider: {
    id: string;
    name: string;
    phone: string;
    approved: boolean;
    hasBankDetails: boolean;
  };
  openJobs: RiderJob[];
  activeJobs: RiderJob[];
  completedToday: RiderJob[];
  stats: {
    deliveredToday: number;
    earnedTodayKobo: number;
    unpaidKobo: number;
    lifetimeDelivered: number;
  };
}

const POLL_MS = 5000;

export function RiderConsole() {
  const [data, setData] = useState<RiderDashboard | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyJobId, setBusyJobId] = useState<string | null>(null);
  const [codes, setCodes] = useState<Record<string, string>>({});
  const [jobErrors, setJobErrors] = useState<Record<string, string>>({});

  const load = useCallback(async (spinner = false) => {
    if (spinner) setLoading(true);
    try {
      const response = await fetch("/api/rider/jobs", { cache: "no-store" });
      if (response.status === 401) {
        setData(null);
        return;
      }
      const payload = (await response.json().catch(() => ({}))) as
        | RiderDashboard
        | { error?: string };
      if (!response.ok) {
        setError(
          "error" in payload && payload.error
            ? payload.error
            : "Could not load rider jobs."
        );
        return;
      }
      setData(payload as RiderDashboard);
      setError(null);
    } catch {
      setError("Network error. Retrying.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(true);
    const timer = window.setInterval(() => {
      void load();
    }, POLL_MS);
    return () => window.clearInterval(timer);
  }, [load]);

  const setCode = useCallback((jobId: string, value: string, digits: boolean) => {
    const cleaned = digits
      ? value.replace(/\D/g, "").slice(0, 4)
      : value.toUpperCase().replace(/[^0-9A-Z]/g, "").slice(0, 6);
    setCodes((current) => ({ ...current, [jobId]: cleaned }));
  }, []);

  async function run(
    jobId: string,
    action: "take" | "pickup" | "deliver"
  ): Promise<void> {
    if (busyJobId) return;
    setBusyJobId(jobId);
    setJobErrors((current) => ({ ...current, [jobId]: "" }));
    setNotice(null);
    try {
      const body =
        action === "take" ? undefined : JSON.stringify({ code: codes[jobId] ?? "" });
      const response = await fetch(`/api/rider/jobs/${jobId}/${action}`, {
        method: "POST",
        headers: body ? { "Content-Type": "application/json" } : undefined,
        body,
      });
      const payload = (await response.json().catch(() => ({}))) as {
        error?: string;
      };
      if (!response.ok) {
        setJobErrors((current) => ({
          ...current,
          [jobId]: payload.error ?? "Could not update this job.",
        }));
        return;
      }
      if (action === "take") {
        setNotice("Job taken. Pick up the food and confirm with the kitchen code.");
      } else if (action === "pickup") {
        setNotice("Pickup confirmed. Deliver the food and enter the student code.");
      } else {
        setNotice("Delivery completed. The fee is now in your earnings.");
      }
      setCodes((current) => ({ ...current, [jobId]: "" }));
      await load();
    } catch {
      setJobErrors((current) => ({
        ...current,
        [jobId]: "Network error. Try again.",
      }));
    } finally {
      setBusyJobId(null);
    }
  }

  async function signOut(): Promise<void> {
    try {
      await fetch("/api/rider/logout", { method: "POST" });
    } finally {
      window.location.assign("/rider/login");
    }
  }

  if (loading && !data) {
    return (
      <div className="shell flex min-h-[60vh] items-center py-12">
        <div className="card mx-auto w-full max-w-md p-6 text-center">
          <p className="eyebrow">Rider jobs</p>
          <h1 className="mt-2 text-2xl text-forest">Loading your jobs</h1>
          <p className="mt-2 text-sm text-ink/55">
            If this does not clear, sign in again.
          </p>
          <Link
            href="/rider/login"
            className="btn-ghost mt-5 inline-flex no-underline"
          >
            Rider sign in
          </Link>
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="shell flex min-h-[60vh] items-center py-12">
        <div className="card mx-auto w-full max-w-md p-6 text-center">
          <p className="eyebrow">Rider jobs</p>
          <h1 className="mt-2 text-2xl text-forest">Sign in to see jobs</h1>
          <p className="mt-2 text-sm text-ink/55">{error}</p>
          <Link
            href="/rider/login"
            className="btn-primary mt-5 inline-flex no-underline"
          >
            Rider sign in
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="shell py-8 sm:py-10">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="eyebrow">Rider jobs</p>
          <h1 className="mt-1 text-3xl text-forest sm:text-4xl">
            {data.rider.name}
          </h1>
          <p className="mt-1 text-sm text-ink/50">
            {data.rider.phone} · {data.rider.hasBankDetails
              ? "Payout account on file"
              : "Add payout details with the Nosh team"}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            className="btn-ghost btn-small"
            onClick={() => void load(true)}
          >
            Refresh
          </button>
          <button
            type="button"
            className="btn-ghost btn-small"
            onClick={() => void signOut()}
          >
            Sign out
          </button>
        </div>
      </div>

      <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Delivered today" value={String(data.stats.deliveredToday)} />
        <Stat label="Earned today" value={formatNaira(data.stats.earnedTodayKobo)} />
        <Stat label="Unpaid" value={formatNaira(data.stats.unpaidKobo)} />
        <Stat label="Lifetime deliveries" value={String(data.stats.lifetimeDelivered)} />
      </div>

      {error ? (
        <p className="mt-4 rounded-xl border border-clay/30 bg-clay/5 p-3 text-xs text-clay">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p className="mt-4 rounded-xl border border-leaf/30 bg-leaf/10 p-3 text-xs text-forest">
          {notice}
        </p>
      ) : null}

      <section className="mt-8">
        <div className="flex items-end justify-between">
          <h2 className="text-xl text-forest">Your active deliveries</h2>
          <p className="text-xs text-ink/45">
            {data.activeJobs.length} active
          </p>
        </div>
        {data.activeJobs.length === 0 ? (
          <p className="mt-3 rounded-2xl border border-dashed border-ink/15 bg-white/40 p-6 text-sm text-ink/45">
            No active delivery. Take a job from the open list below.
          </p>
        ) : (
          <div className="mt-3 grid gap-4 lg:grid-cols-2">
            {data.activeJobs.map((job) => (
              <article key={job.id} className="card p-5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-mono text-xs font-semibold text-forest">
                      {job.reference}
                    </p>
                    <h3 className="mt-1 text-lg text-forest">{job.vendorName}</h3>
                    <p className="text-xs text-ink/50">{job.vendorLocation}</p>
                  </div>
                  <span className="pill border-forest/25 bg-forest/5 text-forest">
                    {job.status === "ASSIGNED" ? "Pick up" : "Deliver"}
                  </span>
                </div>

                <div className="mt-4 rounded-xl border border-ink/10 bg-paper/60 p-3 text-sm">
                  <p className="font-semibold text-ink/80">
                    {job.customerFirstName ?? "Student"} ·{" "}
                    {job.zoneName ?? "Campus zone"}
                  </p>
                  <p className="mt-1 text-xs leading-5 text-ink/60">
                    {job.landmark ?? "No landmark added"}
                  </p>
                  {job.specialInstructions ? (
                    <p className="mt-2 text-xs leading-5 text-ink/55">
                      Note: {job.specialInstructions}
                    </p>
                  ) : null}
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    {job.customerPhone ? (
                      <a
                        className="btn-ghost btn-small no-underline"
                        href={`tel:${job.customerPhone}`}
                      >
                        Call student
                      </a>
                    ) : null}
                    <span className="text-xs text-ink/45">
                      {job.itemCount} item{job.itemCount === 1 ? "" : "s"} · fee{" "}
                      {formatNaira(job.feeKobo)}
                    </span>
                  </div>
                </div>

                {job.status === "ASSIGNED" ? (
                  <form
                    className="mt-4 space-y-2"
                    onSubmit={(event) => {
                      event.preventDefault();
                      void run(job.id, "pickup");
                    }}
                  >
                    <label className="label" htmlFor={`pickup-${job.id}`}>
                      Kitchen pickup code
                    </label>
                    <input
                      id={`pickup-${job.id}`}
                      className="field font-mono text-lg uppercase tracking-[0.3em]"
                      value={codes[job.id] ?? ""}
                      onChange={(event) => setCode(job.id, event.target.value, false)}
                      placeholder="7KD9AM"
                      maxLength={6}
                      autoComplete="off"
                      required
                    />
                    <p className="text-[11px] leading-4 text-ink/40">
                      Ask the kitchen for the 6-character code on their screen.
                      The student does not have this code.
                    </p>
                    <button
                      type="submit"
                      className="btn-primary w-full"
                      disabled={
                        busyJobId === job.id || (codes[job.id] ?? "").length !== 6
                      }
                    >
                      {busyJobId === job.id ? "Checking..." : "Confirm pickup"}
                    </button>
                  </form>
                ) : (
                  <form
                    className="mt-4 space-y-2"
                    onSubmit={(event) => {
                      event.preventDefault();
                      void run(job.id, "deliver");
                    }}
                  >
                    <label className="label" htmlFor={`delivery-${job.id}`}>
                      Student delivery code
                    </label>
                    <input
                      id={`delivery-${job.id}`}
                      className="field font-mono text-lg tracking-[0.4em]"
                      value={codes[job.id] ?? ""}
                      onChange={(event) => setCode(job.id, event.target.value, true)}
                      placeholder="1234"
                      inputMode="numeric"
                      maxLength={4}
                      autoComplete="off"
                      required
                    />
                    <p className="text-[11px] leading-4 text-ink/40">
                      Ask the student for the 4-digit code on their order page.
                      The kitchen pickup code will not work here. Do not
                      complete the delivery without it.
                    </p>
                    <button
                      type="submit"
                      className="btn-primary w-full"
                      disabled={
                        busyJobId === job.id || (codes[job.id] ?? "").length !== 4
                      }
                    >
                      {busyJobId === job.id ? "Checking..." : "Complete delivery"}
                    </button>
                  </form>
                )}
                {jobErrors[job.id] ? (
                  <p className="mt-2 text-xs leading-5 text-clay">
                    {jobErrors[job.id]}
                  </p>
                ) : null}
              </article>
            ))}
          </div>
        )}
      </section>

      <section className="mt-10">
        <div className="flex items-end justify-between">
          <h2 className="text-xl text-forest">Open jobs</h2>
          <p className="text-xs text-ink/45">{data.openJobs.length} waiting</p>
        </div>
        {data.openJobs.length === 0 ? (
          <p className="mt-3 rounded-2xl border border-dashed border-ink/15 bg-white/40 p-6 text-sm text-ink/45">
            No delivery waiting for a rider right now. This page refreshes every
            five seconds.
          </p>
        ) : (
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            {data.openJobs.map((job) => (
              <article key={job.id} className="card p-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-mono text-xs font-semibold text-forest">
                      {job.reference}
                    </p>
                    <h3 className="mt-1 text-sm font-semibold text-ink/80">
                      {job.vendorName} to {job.zoneName ?? "campus"}
                    </h3>
                    <p className="mt-0.5 text-xs text-ink/45">
                      {job.vendorLocation} · {job.itemCount} item
                      {job.itemCount === 1 ? "" : "s"}
                      {job.minutesToReady !== null
                        ? ` · ready ${Math.max(0, job.minutesToReady)} min ago`
                        : ""}
                    </p>
                  </div>
                  <p className="font-mono text-sm font-semibold text-forest">
                    {formatNaira(job.feeKobo)}
                  </p>
                </div>
                <button
                  type="button"
                  className="btn-primary btn-small mt-3 w-full"
                  disabled={busyJobId === job.id}
                  onClick={() => void run(job.id, "take")}
                >
                  {busyJobId === job.id ? "Taking..." : "Take job"}
                </button>
                {jobErrors[job.id] ? (
                  <p className="mt-2 text-xs leading-5 text-clay">
                    {jobErrors[job.id]}
                  </p>
                ) : null}
              </article>
            ))}
          </div>
        )}
      </section>

      <section className="mt-10">
        <h2 className="text-xl text-forest">Completed today</h2>
        {data.completedToday.length === 0 ? (
          <p className="mt-3 rounded-2xl border border-dashed border-ink/15 bg-white/40 p-6 text-sm text-ink/45">
            No completed deliveries yet today.
          </p>
        ) : (
          <ul className="mt-3 divide-y divide-ink/10 rounded-2xl border border-ink/10 bg-white/60">
            {data.completedToday.map((job) => (
              <li
                key={job.id}
                className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm"
              >
                <div>
                  <p className="font-mono text-xs text-forest">{job.reference}</p>
                  <p className="mt-0.5 text-xs text-ink/50">
                    {job.vendorName} · {job.zoneName ?? "campus"}
                  </p>
                </div>
                <div className="text-right text-xs">
                  <p className="font-mono text-forest">{formatNaira(job.feeKobo)}</p>
                  <p className="mt-0.5 text-ink/40">
                    {job.deliveredAt
                      ? `${formatTimeLagos(job.deliveredAt)} · ${relativeFromNow(job.deliveredAt)}`
                      : ""}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="card p-4">
      <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-ink/45">
        {label}
      </p>
      <p className="mt-1 font-mono text-lg font-semibold text-forest">{value}</p>
    </div>
  );
}
