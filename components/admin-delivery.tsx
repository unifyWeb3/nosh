"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { formatNaira, nairaToKobo } from "@/lib/money";
import { formatDateTimeLagos } from "@/lib/time";

interface Bank {
  name: string;
  code: string;
}

interface Zone {
  id: string;
  vendorId: string | null;
  vendorName: string | null;
  name: string;
  feeKobo: number;
  active: boolean;
  sortOrder: number;
}

interface Rider {
  id: string;
  name: string;
  phone: string;
  approved: boolean;
  bankCode: string | null;
  accountNumber: string | null;
  accountName: string | null;
  deliveredToday: number;
  earnedTodayKobo: number;
  unpaidKobo: number;
  activeJobs: number;
}

interface BoardRow {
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
  riderName: string | null;
  assignedMinutes: number | null;
}

interface RiderPayout {
  id: string;
  reference: string;
  riderName: string;
  amountKobo: number;
  status: string;
  orderCount: number;
  createdAt: string;
  completedAt: string | null;
  failureReason: string | null;
}

interface DeliveryData {
  zones: Zone[];
  riders: Rider[];
  board: BoardRow[];
  riderPayouts: RiderPayout[];
  stats: {
    waitingForRider: number;
    activeDeliveries: number;
    deliveredToday: number;
    riderEarningsTodayKobo: number;
    unpaidRiderKobo: number;
  };
}

interface PayoutRunRow {
  riderName: string;
  amountKobo: number;
  status: string | null;
  simulated: boolean;
  error: string | null;
}

export function AdminDeliveryPanel({
  vendors,
  banks,
  onNotice,
  onError,
}: {
  vendors: Array<{ id: string; name: string }>;
  banks: Bank[];
  onNotice: (message: string) => void;
  onError: (message: string) => void;
}) {
  const [data, setData] = useState<DeliveryData | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [payoutRunning, setPayoutRunning] = useState(false);
  const [payoutResults, setPayoutResults] = useState<PayoutRunRow[]>([]);

  const load = useCallback(async (spinner = false) => {
    if (spinner) setLoading(true);
    try {
      const response = await fetch("/api/admin/delivery", { cache: "no-store" });
      if (response.status === 401) {
        onError("Session expired. Sign in again.");
        return;
      }
      const payload = (await response.json().catch(() => ({}))) as
        | DeliveryData
        | { error?: string };
      if (!response.ok) {
        onError(
          "error" in payload && payload.error
            ? payload.error
            : "Could not load delivery data."
        );
        return;
      }
      setData(payload as DeliveryData);
    } catch {
      onError("Network error while loading delivery data.");
    } finally {
      setLoading(false);
    }
  }, [onError]);

  useEffect(() => {
    void load(true);
    const timer = window.setInterval(() => {
      void load();
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [load]);

  async function send(
    key: string,
    input: string,
    init: RequestInit,
    success: string
  ): Promise<boolean> {
    if (busy) return false;
    setBusy(key);
    try {
      const response = await fetch(input, init);
      const body = (await response.json().catch(() => ({}))) as {
        error?: string;
      };
      if (!response.ok) {
        onError(body.error ?? "That action did not complete.");
        return false;
      }
      onNotice(success);
      await load();
      return true;
    } catch {
      onError("Network error. Try again.");
      return false;
    } finally {
      setBusy(null);
    }
  }

  async function addZone(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const name = String(form.get("zoneName") ?? "").trim();
    const feeNaira = Number(form.get("zoneFee") ?? 0);
    const vendorId = String(form.get("zoneScope") ?? "");
    if (!name) {
      onError("Give the zone a name.");
      return;
    }
    if (!Number.isFinite(feeNaira) || feeNaira < 0) {
      onError("Enter a delivery fee in naira.");
      return;
    }
    const saved = await send(
      "zone-create",
      "/api/admin/delivery/zones",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          vendorId: vendorId || null,
          name,
          feeKobo: nairaToKobo(feeNaira),
          active: true,
        }),
      },
      `Zone ${name} added.`
    );
    if (saved) event.currentTarget.reset();
  }

  async function toggleZone(zone: Zone) {
    await send(
      `zone-${zone.id}`,
      `/api/admin/delivery/zones/${zone.id}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ active: !zone.active }),
      },
      `${zone.name} ${zone.active ? "paused" : "enabled"}.`
    );
  }

  async function removeZone(zone: Zone) {
    if (!window.confirm(`Remove the zone ${zone.name}?`)) return;
    await send(
      `zone-${zone.id}`,
      `/api/admin/delivery/zones/${zone.id}`,
      { method: "DELETE" },
      `${zone.name} removed.`
    );
  }

  async function addRider(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const payload = {
      name: String(form.get("riderName") ?? "").trim(),
      phone: String(form.get("riderPhone") ?? "").trim(),
      pin: String(form.get("riderPin") ?? "").trim(),
      approved: true,
      bankCode: String(form.get("riderBank") ?? "").trim() || undefined,
      accountNumber:
        String(form.get("riderAccount") ?? "").trim() || undefined,
      accountName:
        String(form.get("riderAccountName") ?? "").trim() || undefined,
    };
    const saved = await send(
      "rider-create",
      "/api/admin/riders",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      },
      `Rider ${payload.name} added.`
    );
    if (saved) event.currentTarget.reset();
  }

  async function saveRider(
    rider: Rider,
    event: React.FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const pin = String(form.get("riderNewPin") ?? "").trim();
    await send(
      `rider-${rider.id}`,
      `/api/admin/riders/${rider.id}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bankCode: String(form.get("bankCode") ?? "").trim() || null,
          accountNumber:
            String(form.get("accountNumber") ?? "").trim() || null,
          accountName:
            String(form.get("accountName") ?? "").trim() || null,
          ...(pin ? { pin } : {}),
        }),
      },
      `${rider.name} updated.`
    );
  }

  async function toggleRider(rider: Rider) {
    await send(
      `rider-${rider.id}`,
      `/api/admin/riders/${rider.id}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ approved: !rider.approved }),
      },
      `${rider.name} ${rider.approved ? "paused" : "approved"}.`
    );
  }

  async function failDelivery(row: BoardRow) {
    if (
      !window.confirm(
        `Fail delivery for ${row.reference} and refund the student in full?`
      )
    ) {
      return;
    }
    const response = await fetch(
      `/api/admin/orders/${row.id}/fail-delivery`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: "Delivery could not be completed" }),
      }
    ).catch(() => null);
    if (!response) {
      onError("Network error. Try again.");
      return;
    }
    const body = (await response.json().catch(() => ({}))) as {
      error?: string;
      refund?: { simulated?: boolean; refundStatus?: string };
    };
    if (!response.ok) {
      onError(body.error ?? "Could not fail and refund this delivery.");
      return;
    }
    onNotice(
      body.refund?.simulated
        ? `Delivery ${row.reference} refunded (SIMULATED in test mode).`
        : `Delivery ${row.reference} refunded (${body.refund?.refundStatus?.toLowerCase() ?? "started"}).`
    );
    await load();
  }

  async function runRiderPayouts() {
    if (!window.confirm("Run rider payouts for all unpaid deliveries?")) return;
    setPayoutRunning(true);
    setPayoutResults([]);
    try {
      const response = await fetch("/api/admin/rider-payouts/run", {
        method: "POST",
      });
      const body = (await response.json().catch(() => ({}))) as {
        error?: string;
        results?: PayoutRunRow[];
      };
      if (!response.ok) {
        onError(body.error ?? "The rider payout run failed.");
        return;
      }
      setPayoutResults(body.results ?? []);
      onNotice("Rider payout batch finished.");
      await load();
    } catch {
      onError("Network error during the rider payout run.");
    } finally {
      setPayoutRunning(false);
    }
  }

  if (loading && !data) {
    return (
      <p className="mt-6 rounded-2xl border border-dashed border-ink/15 bg-white/40 p-6 text-sm text-ink/45">
        Loading delivery board...
      </p>
    );
  }

  if (!data) {
    return (
      <p className="mt-6 rounded-2xl border border-clay/25 bg-clay/5 p-6 text-sm text-clay">
        Delivery data could not load. Refresh the page to try again.
      </p>
    );
  }

  return (
    <section className="mt-6 space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <Stat label="Waiting for rider" value={String(data.stats.waitingForRider)} note="Ready delivery orders" />
        <Stat label="Active deliveries" value={String(data.stats.activeDeliveries)} note="Assigned or picked up" />
        <Stat label="Delivered today" value={String(data.stats.deliveredToday)} note="Completed rides" />
        <Stat label="Rider earnings today" value={formatNaira(data.stats.riderEarningsTodayKobo)} note="Delivery fees" />
        <Stat label="Rider unpaid" value={formatNaira(data.stats.unpaidRiderKobo)} note="Next rider batch" />
      </div>

      <div>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 className="text-xl text-forest">Live delivery board</h2>
          <p className="text-xs text-ink/45">
            Refreshes every 15 seconds · {data.board.length} open
          </p>
        </div>
        <div className="table-wrap mt-3 bg-white/60">
          <table className="data-table">
            <thead>
              <tr>
                <th>Order</th>
                <th>Kitchen</th>
                <th>Student</th>
                <th>Drop off</th>
                <th>Rider</th>
                <th>Status</th>
                <th className="text-right">Fee</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {data.board.length === 0 ? (
                <tr>
                  <td colSpan={8} className="text-ink/45">
                    No delivery is waiting or in progress right now.
                  </td>
                </tr>
              ) : (
                data.board.map((row) => (
                  <tr key={row.id}>
                    <td>
                      <Link
                        href={`/o/${row.reference}`}
                        className="font-mono text-xs text-forest"
                      >
                        {row.reference}
                      </Link>
                      <p className="mt-1 text-[10px] text-ink/40">
                        {row.itemCount} item{row.itemCount === 1 ? "" : "s"}
                      </p>
                    </td>
                    <td className="text-xs">{row.vendorName}</td>
                    <td className="text-xs">
                      {row.customerFirstName ?? "Student"}
                      {row.customerPhone ? (
                        <p className="mt-0.5 font-mono text-[10px] text-ink/40">
                          {row.customerPhone}
                        </p>
                      ) : null}
                    </td>
                    <td className="max-w-[220px] text-xs">
                      {row.zoneName ?? "-"}
                      {row.landmark ? (
                        <p className="mt-0.5 text-[10px] leading-4 text-ink/45">
                          {row.landmark}
                        </p>
                      ) : null}
                    </td>
                    <td className="text-xs">
                      {row.riderName ?? (
                        <span className="text-[#7c5c1d]">Not assigned</span>
                      )}
                    </td>
                    <td>
                      <span className="pill border-ink/15 bg-ink/5 text-ink/60">
                        {row.status.toLowerCase().replace(/_/g, " ")}
                      </span>
                      <p className="mt-1 text-[10px] text-ink/40">
                        {row.status === "READY"
                          ? row.minutesToReady !== null
                            ? `ready ${row.minutesToReady} min`
                            : ""
                          : row.assignedMinutes !== null
                            ? `assigned ${row.assignedMinutes} min`
                            : ""}
                      </p>
                    </td>
                    <td className="text-right font-mono text-xs">
                      {formatNaira(row.feeKobo)}
                    </td>
                    <td className="text-right">
                      {row.status === "READY" || row.status === "ASSIGNED" ? (
                        <button
                          type="button"
                          className="btn-ghost btn-small"
                          disabled={busy === `fail-${row.id}`}
                          onClick={() => void failDelivery(row)}
                        >
                          Fail + refund
                        </button>
                      ) : null}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-[1.2fr_1fr]">
        <div className="card p-5">
          <h2 className="text-lg text-forest">Delivery zones</h2>
          <p className="mt-1 text-xs leading-5 text-ink/45">
            A kitchen&apos;s own zones replace the campus default list for that
            kitchen. Fees are flat and stored in kobo.
          </p>
          <form onSubmit={addZone} className="mt-4 grid gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="label" htmlFor="zone-scope">
                Applies to
              </label>
              <select id="zone-scope" name="zoneScope" className="field">
                <option value="">Campus default (all kitchens)</option>
                {vendors.map((vendor) => (
                  <option key={vendor.id} value={vendor.id}>
                    {vendor.name} only
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="zone-name">
                Zone name
              </label>
              <input
                id="zone-name"
                name="zoneName"
                className="field"
                placeholder="Moremi Hall"
                maxLength={60}
                required
              />
            </div>
            <div>
              <label className="label" htmlFor="zone-fee">
                Fee (naira)
              </label>
              <input
                id="zone-fee"
                name="zoneFee"
                className="field font-mono"
                inputMode="decimal"
                placeholder="300"
                required
              />
            </div>
            <button
              type="submit"
              className="btn-primary btn-small sm:col-span-2"
              disabled={busy === "zone-create"}
            >
              {busy === "zone-create" ? "Adding..." : "Add zone"}
            </button>
          </form>

          <ul className="mt-4 divide-y divide-ink/10 rounded-xl border border-ink/10">
            {data.zones.length === 0 ? (
              <li className="px-3 py-4 text-xs text-ink/45">
                No zones yet. Delivery stays hidden at checkout until a zone is
                active.
              </li>
            ) : (
              data.zones.map((zone) => (
                <li
                  key={zone.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-3 py-3 text-sm"
                >
                  <div>
                    <p className="font-medium text-ink/80">{zone.name}</p>
                    <p className="mt-0.5 text-[11px] text-ink/45">
                      {zone.vendorName ?? "Campus default"} ·{" "}
                      {formatNaira(zone.feeKobo)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className={
                        zone.active
                          ? "pill border-leaf/30 bg-leaf/10 text-forest"
                          : "pill border-ink/15 bg-ink/5 text-ink/45"
                      }
                    >
                      {zone.active ? "Active" : "Paused"}
                    </span>
                    <button
                      type="button"
                      className="btn-ghost btn-small"
                      disabled={busy === `zone-${zone.id}`}
                      onClick={() => void toggleZone(zone)}
                    >
                      {zone.active ? "Pause" : "Enable"}
                    </button>
                    <button
                      type="button"
                      className="btn-ghost btn-small"
                      disabled={busy === `zone-${zone.id}`}
                      onClick={() => void removeZone(zone)}
                    >
                      Remove
                    </button>
                  </div>
                </li>
              ))
            )}
          </ul>
        </div>

        <div className="card p-5">
          <h2 className="text-lg text-forest">Add a rider</h2>
          <p className="mt-1 text-xs leading-5 text-ink/45">
            Riders sign in with phone and PIN. Bank details are checked against
            Novac before each payout, and test mode records the transfer as
            SIMULATED instead of pretending it was paid.
          </p>
          <form onSubmit={addRider} className="mt-4 grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="rider-name">
                Name
              </label>
              <input
                id="rider-name"
                name="riderName"
                className="field"
                maxLength={80}
                required
              />
            </div>
            <div>
              <label className="label" htmlFor="rider-phone">
                Phone
              </label>
              <input
                id="rider-phone"
                name="riderPhone"
                className="field"
                inputMode="tel"
                placeholder="08012345678"
                required
              />
            </div>
            <div>
              <label className="label" htmlFor="rider-pin">
                Six-digit PIN
              </label>
              <input
                id="rider-pin"
                name="riderPin"
                className="field font-mono"
                inputMode="numeric"
                pattern="\d{6}"
                placeholder="123456"
                required
              />
            </div>
            <div>
              <label className="label" htmlFor="rider-bank">
                Bank
              </label>
              {banks.length > 0 ? (
                <select id="rider-bank" name="riderBank" className="field">
                  <option value="">Choose bank</option>
                  {banks.map((bank) => (
                    <option key={bank.code} value={bank.code}>
                      {bank.name}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  id="rider-bank"
                  name="riderBank"
                  className="field"
                  placeholder="Bank code"
                />
              )}
            </div>
            <div>
              <label className="label" htmlFor="rider-account">
                Account number
              </label>
              <input
                id="rider-account"
                name="riderAccount"
                className="field font-mono"
                inputMode="numeric"
                maxLength={10}
                placeholder="0123456789"
              />
            </div>
            <div>
              <label className="label" htmlFor="rider-account-name">
                Account name
              </label>
              <input
                id="rider-account-name"
                name="riderAccountName"
                className="field"
                maxLength={120}
              />
            </div>
            <button
              type="submit"
              className="btn-primary btn-small sm:col-span-2"
              disabled={busy === "rider-create"}
            >
              {busy === "rider-create" ? "Adding..." : "Add rider"}
            </button>
          </form>
        </div>
      </div>

      <div>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 className="text-xl text-forest">Riders</h2>
          <p className="text-xs text-ink/45">{data.riders.length} accounts</p>
        </div>
        {data.riders.length === 0 ? (
          <p className="mt-3 rounded-2xl border border-dashed border-ink/15 bg-white/40 p-6 text-sm text-ink/45">
            No riders yet. Add one above, or use the demo rider in test mode.
          </p>
        ) : (
          <div className="mt-3 grid gap-4 lg:grid-cols-2">
            {data.riders.map((rider) => (
              <article key={rider.id} className="card p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-ink/80">
                      {rider.name}
                    </p>
                    <p className="mt-0.5 font-mono text-[11px] text-ink/45">
                      {rider.phone}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className={
                        rider.approved
                          ? "pill border-leaf/30 bg-leaf/10 text-forest"
                          : "pill border-gold/40 bg-gold/10 text-[#7c5c1d]"
                      }
                    >
                      {rider.approved ? "Approved" : "Waiting"}
                    </span>
                    <button
                      type="button"
                      className="btn-ghost btn-small"
                      disabled={busy === `rider-${rider.id}`}
                      onClick={() => void toggleRider(rider)}
                    >
                      {rider.approved ? "Pause" : "Approve"}
                    </button>
                  </div>
                </div>

                <div className="mt-3 grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
                  <MiniStat label="Today" value={String(rider.deliveredToday)} />
                  <MiniStat label="Earned" value={formatNaira(rider.earnedTodayKobo)} />
                  <MiniStat label="Unpaid" value={formatNaira(rider.unpaidKobo)} />
                  <MiniStat label="Active" value={String(rider.activeJobs)} />
                </div>

                <form
                  className="mt-4 grid gap-2 sm:grid-cols-2"
                  onSubmit={(event) => void saveRider(rider, event)}
                >
                  <div>
                    <label className="label" htmlFor={`bank-${rider.id}`}>
                      Bank
                    </label>
                    {banks.length > 0 ? (
                      <select
                        id={`bank-${rider.id}`}
                        name="bankCode"
                        className="field"
                        defaultValue={rider.bankCode ?? ""}
                      >
                        <option value="">No bank</option>
                        {banks.map((bank) => (
                          <option key={bank.code} value={bank.code}>
                            {bank.name}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        id={`bank-${rider.id}`}
                        name="bankCode"
                        className="field"
                        defaultValue={rider.bankCode ?? ""}
                      />
                    )}
                  </div>
                  <div>
                    <label className="label" htmlFor={`account-${rider.id}`}>
                      Account number
                    </label>
                    <input
                      id={`account-${rider.id}`}
                      name="accountNumber"
                      className="field font-mono"
                      inputMode="numeric"
                      maxLength={10}
                      defaultValue={rider.accountNumber ?? ""}
                    />
                  </div>
                  <div>
                    <label className="label" htmlFor={`account-name-${rider.id}`}>
                      Account name
                    </label>
                    <input
                      id={`account-name-${rider.id}`}
                      name="accountName"
                      className="field"
                      maxLength={120}
                      defaultValue={rider.accountName ?? ""}
                    />
                  </div>
                  <div>
                    <label className="label" htmlFor={`new-pin-${rider.id}`}>
                      New PIN (optional)
                    </label>
                    <input
                      id={`new-pin-${rider.id}`}
                      name="riderNewPin"
                      className="field font-mono"
                      inputMode="numeric"
                      pattern="\d{6}"
                      placeholder="Leave blank to keep"
                    />
                  </div>
                  <button
                    type="submit"
                    className="btn-ghost btn-small sm:col-span-2"
                    disabled={busy === `rider-${rider.id}`}
                  >
                    {busy === `rider-${rider.id}` ? "Saving..." : "Save rider"}
                  </button>
                </form>
              </article>
            ))}
          </div>
        )}
      </div>

      <div className="card p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-lg text-forest">Rider payouts</h2>
            <p className="mt-1 text-xs leading-5 text-ink/45">
              Each completed delivery pays its delivery fee. The batch runs a
              bank name check, then transfers from the Nosh balance. Test mode
              records SIMULATED when Novac cannot move real money.
            </p>
          </div>
          <button
            type="button"
            className="btn-primary btn-small"
            disabled={payoutRunning}
            onClick={() => void runRiderPayouts()}
          >
            {payoutRunning ? "Running..." : "Run rider payouts"}
          </button>
        </div>

        {payoutResults.length > 0 ? (
          <ul className="mt-4 space-y-1 text-xs">
            {payoutResults.map((row) => (
              <li key={row.riderName} className="flex justify-between gap-3">
                <span>
                  {row.riderName}
                  {row.status ? ` · ${row.status.toLowerCase()}` : ""}
                  {row.simulated ? " (simulated)" : ""}
                </span>
                <span className="font-mono">{formatNaira(row.amountKobo)}</span>
              </li>
            ))}
          </ul>
        ) : null}

        <div className="table-wrap mt-4">
          <table className="data-table">
            <thead>
              <tr>
                <th>Reference</th>
                <th>Rider</th>
                <th>Status</th>
                <th>Deliveries</th>
                <th className="text-right">Amount</th>
                <th>Run</th>
              </tr>
            </thead>
            <tbody>
              {data.riderPayouts.length === 0 ? (
                <tr>
                  <td colSpan={6} className="text-ink/45">
                    No rider payout batch yet.
                  </td>
                </tr>
              ) : (
                data.riderPayouts.map((payout) => (
                  <tr key={payout.id}>
                    <td className="font-mono text-xs">{payout.reference}</td>
                    <td className="text-xs">{payout.riderName}</td>
                    <td>
                      <span className="pill border-ink/15 bg-ink/5 text-ink/55">
                        {payout.status.toLowerCase()}
                      </span>
                      {payout.failureReason ? (
                        <p className="mt-1 max-w-[220px] text-[10px] leading-4 text-clay/80">
                          {payout.failureReason}
                        </p>
                      ) : null}
                    </td>
                    <td className="text-xs">{payout.orderCount}</td>
                    <td className="text-right font-mono text-xs">
                      {formatNaira(payout.amountKobo)}
                    </td>
                    <td className="text-xs text-ink/45">
                      {formatDateTimeLagos(payout.createdAt)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}

function Stat({
  label,
  value,
  note,
}: {
  label: string;
  value: string;
  note: string;
}) {
  return (
    <div className="card p-4">
      <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-ink/40">
        {label}
      </p>
      <p className="mt-1 font-display text-xl text-forest">{value}</p>
      <p className="mt-0.5 text-[11px] text-ink/45">{note}</p>
    </div>
  );
}

function MiniStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg bg-ink/[0.03] px-2 py-1.5">
      <p className="text-[9px] uppercase tracking-[0.1em] text-ink/40">
        {label}
      </p>
      <p className="mt-0.5 font-mono text-xs text-ink/75">{value}</p>
    </div>
  );
}
