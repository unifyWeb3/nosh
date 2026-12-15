"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { formatNaira, nairaToKobo } from "@/lib/money";
import { minutesToTimeInput, parseTimeInput } from "@/lib/order-policy";
import { formatDateTimeLagos, formatTimeLagos } from "@/lib/time";
import type { OrderView } from "@/components/order-tracker";
import {
  AdminStaffPanel,
  type SessionRow,
  type StaffRow,
} from "@/components/admin-staff";
import { AdminDeliveryPanel } from "@/components/admin-delivery";

interface MenuItem {
  id: string;
  name: string;
  description: string | null;
  category: string;
  imageUrl: string | null;
  priceKobo: number;
  available: boolean;
  sortOrder: number;
  modifiers: Array<{
    id: string;
    name: string;
    priceKobo: number;
    available: boolean;
  }>;
}

interface AdminVendor {
  id: string;
  slug: string;
  name: string;
  location: string;
  isOpen: boolean;
  prepMinutes: number;
  opensAtMinutes: number | null;
  closesAtMinutes: number | null;
  payoutBankCode: string | null;
  payoutAccountNumber: string | null;
  payoutAccountName: string | null;
  splitReferenceCode: string | null;
  menuItems: MenuItem[];
}

interface PayoutRow {
  id: string;
  reference: string;
  vendorName: string;
  amountKobo: number;
  status: string;
  orderCount: number;
  narration: string;
  failureReason: string | null;
  createdAt: string;
  completedAt: string | null;
}

interface WebhookRow {
  id: string;
  reference: string | null;
  receivedAt: string;
  processedAt: string | null;
  sourceIp: string | null;
  ipAllowed: boolean;
  result: string | null;
}

interface NotificationRow {
  id: string;
  reference: string;
  channel: string;
  event: string;
  recipient: string;
  status: string;
  provider: string | null;
  error: string | null;
  attempts: number;
  createdAt: string;
  sentAt: string | null;
}

interface Overview {
  stats: {
    paidOrdersToday: number;
    paidVolumeTodayKobo: number;
    feesTodayKobo: number;
    unpaidPayoutsKobo: number;
    openVendors: number;
    totalVendors: number;
  };
  vendors: AdminVendor[];
  staff: StaffRow[];
  sessions: SessionRow[];
  orders: OrderView[];
  payouts: PayoutRow[];
  platformFee: { kobo: number; label: string; source: string };
  webhooks: WebhookRow[];
  notifications: NotificationRow[];
  emailHealth?: {
    configured: boolean;
    sandboxSender: boolean;
    failedCount: number;
    lastFailure: { error: string | null; at: string } | null;
  };
}

interface Bank {
  name: string;
  code: string;
}

type Tab = "overview" | "kitchens" | "delivery" | "settlements" | "settings";

const REFUNDABLE = new Set([
  "PAID",
  "ACCEPTED",
  "READY",
  "ASSIGNED",
  "REJECTED",
]);

export function AdminConsole() {
  const [password, setPassword] = useState("");
  const [loggingIn, setLoggingIn] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  const [data, setData] = useState<Overview | null>(null);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("overview");

  const [banks, setBanks] = useState<Bank[]>([]);
  const [bankSource, setBankSource] = useState<"novac" | "fallback" | "none">(
    "none"
  );

  const load = useCallback(async (spinner = false) => {
    if (spinner) setLoading(true);
    try {
      const response = await fetch("/api/admin/overview", { cache: "no-store" });
      if (response.status === 401) {
        setData(null);
        return;
      }
      const payload = (await response.json().catch(() => ({}))) as
        | Overview
        | { error?: string };
      if (!response.ok) {
        setError(
          "error" in payload && payload.error
            ? payload.error
            : "Could not load the admin data."
        );
        return;
      }
      setData(payload as Overview);
      setError(null);
    } catch {
      setError("Network error while loading admin data.");
    } finally {
      if (spinner) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(true);
  }, [load]);

  useEffect(() => {
    if (!data) return;
    fetch("/api/admin/banks")
      .then((response) => (response.ok ? response.json() : null))
      .then((payload: { banks?: Bank[]; source?: string } | null) => {
        if (!payload?.banks) return;
        setBanks(payload.banks);
        setBankSource(payload.source === "novac" ? "novac" : "fallback");
      })
      .catch(() => undefined);
  }, [data]);

  async function login(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoggingIn(true);
    setLoginError(null);
    try {
      const response = await fetch("/api/admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const payload = (await response.json().catch(() => ({}))) as {
        error?: string;
      };
      if (!response.ok) {
        setLoginError(payload.error ?? "Could not sign in.");
        return;
      }
      setPassword("");
      await load(true);
    } catch {
      setLoginError("Network error. Try again.");
    } finally {
      setLoggingIn(false);
    }
  }

  async function logout() {
    await fetch("/api/admin/logout", { method: "POST" }).catch(() => undefined);
    setData(null);
  }

  async function request(
    input: string,
    init?: RequestInit
  ): Promise<{ ok: boolean; body: Record<string, unknown> }> {
    const response = await fetch(input, init).catch(() => null);
    if (!response) return { ok: false, body: { error: "Network error." } };
    if (response.status === 401) {
      setData(null);
      return { ok: false, body: { error: "Session expired. Sign in again." } };
    }
    const body = (await response.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;
    return { ok: response.ok, body };
  }

  async function refund(order: OrderView) {
    if (!window.confirm(`Refund ${order.reference} in full?`)) return;
    setNotice(null);
    setError(null);
    const { ok, body } = await request(
      `/api/admin/orders/${order.id}/refund`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: "Refunded by Nosh admin" }),
      }
    );
    if (!ok) {
      setError(String(body.error ?? "Refund failed."));
      return;
    }
    const refundBody = body.refund as
      | { simulated?: boolean; refundStatus?: string }
      | undefined;
    setNotice(
      refundBody?.simulated
        ? `Refund recorded as SIMULATED in test mode for ${order.reference}.`
        : `Refund ${refundBody?.refundStatus?.toLowerCase() ?? "started"} for ${order.reference}.`
    );
    await load(false);
  }

  async function toggleVendor(vendor: AdminVendor) {
    const { ok, body } = await request(`/api/admin/vendors/${vendor.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isOpen: !vendor.isOpen }),
    });
    if (!ok) {
      setError(String(body.error ?? "Could not update the kitchen."));
      return;
    }
    await load(false);
  }

  async function toggleItem(item: MenuItem) {
    const { ok, body } = await request(`/api/admin/menu/${item.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ available: !item.available }),
    });
    if (!ok) {
      setError(String(body.error ?? "Could not update the item."));
      return;
    }
    await load(false);
  }

  const refundableCount = useMemo(
    () => data?.orders.filter((order) => REFUNDABLE.has(order.status)).length ?? 0,
    [data]
  );

  if (!data) {
    return (
      <div className="shell flex min-h-[70vh] items-center py-12">
        <div className="mx-auto grid w-full max-w-4xl gap-8 md:grid-cols-[1.1fr_1fr] md:items-center">
          <div>
            <p className="eyebrow">Admin console</p>
            <h1 className="mt-3 text-balance text-4xl text-forest sm:text-5xl">
              The whole campus, one ledger.
            </h1>
            <p className="mt-4 max-w-md text-sm leading-6 text-ink/65">
              Menus, refunds, settlements and the platform fee. Admin actions are
              separate from vendor actions, and every refund is a full Novac
              refund against the verified payment.
            </p>
            <dl className="mt-6 grid grid-cols-3 gap-3 text-sm">
              <div>
                <dt className="text-[10px] uppercase tracking-[0.12em] text-ink/40">
                  Vendors
                </dt>
                <dd className="mt-1 font-display text-2xl text-forest">
                  -
                </dd>
              </div>
              <div>
                <dt className="text-[10px] uppercase tracking-[0.12em] text-ink/40">
                  Open
                </dt>
                <dd className="mt-1 font-display text-2xl text-forest">
                  -
                </dd>
              </div>
              <div>
                <dt className="text-[10px] uppercase tracking-[0.12em] text-ink/40">
                  Unpaid
                </dt>
                <dd className="mt-1 font-display text-2xl text-forest">
                  -
                </dd>
              </div>
            </dl>
          </div>

          <div className="card p-6 sm:p-8">
            <h2 className="text-xl text-forest">Admin sign in</h2>
            <p className="mt-1 text-xs text-ink/45">
              One password. The session is a signed httpOnly cookie.
            </p>
            <form onSubmit={login} className="mt-5 space-y-4">
              <div>
                <label className="label" htmlFor="admin-password">
                  Password
                </label>
                <input
                  id="admin-password"
                  className="field"
                  type="password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  autoComplete="current-password"
                  required
                />
              </div>
              {loginError ? (
                <p className="rounded-xl border border-clay/30 bg-clay/5 p-3 text-xs text-clay">
                  {loginError}
                </p>
              ) : null}
              {error ? (
                <p className="rounded-xl border border-clay/30 bg-clay/5 p-3 text-xs text-clay">
                  {error}
                </p>
              ) : null}
              <button type="submit" className="btn-primary w-full" disabled={loggingIn}>
                {loggingIn ? "Signing in…" : "Open admin"}
              </button>
            </form>
            <p className="mt-4 text-[11px] leading-5 text-ink/40">
              Set <span className="font-mono">ADMIN_PASSWORD</span> in the
              environment. Demo instructions live in the{" "}
              <Link href="/demo">demo guide</Link>.
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="shell py-8">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-ink/10 pb-6">
        <div>
          <p className="eyebrow">Admin console</p>
          <h1 className="mt-1 text-3xl text-forest">Campus operations</h1>
          <p className="mt-1 text-sm text-ink/50">
            {data.stats.totalVendors} kitchens · {refundableCount} refundable
            order{refundableCount === 1 ? "" : "s"} in the last 40
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-ghost btn-small" onClick={() => load(false)}>
            Refresh
          </button>
          <a href="/api/health" className="btn-ghost btn-small no-underline">
            Health
          </a>
          <button type="button" className="btn-ghost btn-small" onClick={logout}>
            Sign out
          </button>
        </div>
      </div>

      <nav className="mt-5 flex flex-wrap gap-1 border-b border-ink/10 pb-px">
        {(
          [
            ["overview", "Overview"],
            ["kitchens", "Kitchens & menus"],
            ["delivery", "Delivery"],
            ["settlements", "Settlements"],
            ["settings", "Settings"],
          ] as Array<[Tab, string]>
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={
              tab === key
                ? "rounded-t-lg border border-b-0 border-ink/10 bg-white/70 px-4 py-2 text-sm font-semibold text-forest"
                : "px-4 py-2 text-sm text-ink/50 hover:text-forest"
            }
          >
            {label}
          </button>
        ))}
      </nav>

      {notice ? (
        <div className="mt-5 flex items-start justify-between gap-4 rounded-xl border border-leaf/30 bg-leaf/10 p-3 text-xs text-forest">
          <p>{notice}</p>
          <button type="button" onClick={() => setNotice(null)}>
            Dismiss
          </button>
        </div>
      ) : null}
      {error ? (
        <div className="mt-5 flex items-start justify-between gap-4 rounded-xl border border-clay/30 bg-clay/5 p-3 text-xs text-clay">
          <p>{error}</p>
          <button type="button" onClick={() => setError(null)}>
            Dismiss
          </button>
        </div>
      ) : null}

      {tab === "overview" ? (
        <section className="mt-6 space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Paid today" value={formatNaira(data.stats.paidVolumeTodayKobo)} note={`${data.stats.paidOrdersToday} orders`} />
            <Stat label="Platform fees today" value={formatNaira(data.stats.feesTodayKobo)} note="Stays with Nosh" />
            <Stat label="Awaiting settlement" value={formatNaira(data.stats.unpaidPayoutsKobo)} note="Collected subtotals" />
            <Stat label="Kitchens open" value={`${data.stats.openVendors}/${data.stats.totalVendors}`} note="Accepting orders" />
          </div>

          <div>
            <div className="flex items-end justify-between gap-4">
              <h2 className="text-xl text-forest">Recent orders</h2>
              <p className="text-xs text-ink/45">Last 40 · newest first</p>
            </div>
            <div className="table-wrap mt-3 bg-white/60">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Order</th>
                    <th>Kitchen</th>
                    <th>Student</th>
                    <th>Status</th>
                    <th className="text-right">Total</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {data.orders.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="text-ink/45">
                        No orders yet.
                      </td>
                    </tr>
                  ) : (
                    data.orders.map((order) => (
                      <tr key={order.id}>
                        <td>
                          <Link
                            href={`/o/${order.reference}`}
                            className="font-mono text-xs text-forest"
                          >
                            {order.reference}
                          </Link>
                          <p className="mt-1 text-[11px] text-ink/40">
                            {formatDateTimeLagos(order.createdAt)}
                          </p>
                        </td>
                        <td className="text-xs">{order.vendor.name}</td>
                        <td className="text-xs">{order.customer.name}</td>
                        <td>
                          <span className="pill border-ink/15 bg-ink/5 text-ink/55">
                            {order.status.toLowerCase()}
                          </span>
                          {order.payment?.lastVerifyError ? (
                            <p className="mt-1 max-w-[220px] text-[10px] leading-4 text-clay/80">
                              {order.payment.lastVerifyError}
                            </p>
                          ) : null}
                        </td>
                        <td className="text-right font-mono text-xs">
                          {formatNaira(order.totalKobo)}
                        </td>
                        <td className="text-right">
                          {REFUNDABLE.has(order.status) ? (
                            <button
                              type="button"
                              onClick={() => refund(order)}
                              className="btn-ghost btn-small"
                            >
                              Refund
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

          <div>
            <div className="flex items-end justify-between gap-4">
              <h2 className="text-xl text-forest">Webhook log</h2>
              <p className="text-xs text-ink/45">Last 15 · newest first · webhooks trigger Verify, never mark paid alone</p>
            </div>
            <div className="table-wrap mt-3 bg-white/60">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Received</th>
                    <th>Reference</th>
                    <th>Result</th>
                    <th>IP allowed</th>
                  </tr>
                </thead>
                <tbody>
                  {(data.webhooks ?? []).length === 0 ? (
                    <tr>
                      <td colSpan={4} className="text-ink/45">
                        No webhooks received yet. Point Novac at /api/webhooks/novac (see the demo guide).
                      </td>
                    </tr>
                  ) : (
                    (data.webhooks ?? []).map((webhook) => (
                      <tr key={webhook.id}>
                        <td className="text-xs">
                          {formatDateTimeLagos(webhook.receivedAt)}
                          {webhook.processedAt ? (
                            <p className="mt-1 text-[10px] text-ink/40">
                              processed {formatDateTimeLagos(webhook.processedAt)}
                            </p>
                          ) : (
                            <p className="mt-1 text-[10px] text-gold">pending</p>
                          )}
                        </td>
                        <td>
                          {webhook.reference ? (
                            <Link
                              href={`/o/${webhook.reference}`}
                              className="font-mono text-xs text-forest"
                            >
                              {webhook.reference}
                            </Link>
                          ) : (
                            <span className="text-xs text-ink/40">-</span>
                          )}
                        </td>
                        <td className="max-w-[320px] text-xs">{webhook.result ?? "-"}</td>
                        <td>
                          <span
                            className={
                              webhook.ipAllowed
                                ? "pill border-leaf/30 bg-leaf/10 text-forest"
                                : "pill border-ink/15 bg-ink/5 text-ink/55"
                            }
                          >
                            {webhook.ipAllowed ? "yes" : "no"}
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div>
            <div className="flex items-end justify-between gap-4">
              <h2 className="text-xl text-forest">Notification log</h2>
              <p className="text-xs text-ink/45">
                Last 15 · newest first · SIMULATED means no provider key is configured yet
              </p>
            </div>
            {data.emailHealth &&
            (data.emailHealth.failedCount > 0 ||
              data.emailHealth.sandboxSender ||
              !data.emailHealth.configured) ? (
              <div className="mt-3 rounded-xl border border-clay/30 bg-clay/5 p-4 text-xs leading-5 text-clay">
                <p className="font-semibold">
                  {data.emailHealth.failedCount > 0
                    ? `${data.emailHealth.failedCount} email${
                        data.emailHealth.failedCount === 1 ? "" : "s"
                      } failed to send`
                    : "Email is not reaching students yet"}
                </p>
                {data.emailHealth.sandboxSender ? (
                  <p className="mt-1">
                    The sender is Resend&apos;s test address, which only
                    delivers to the Resend account owner. Verify a domain in
                    Resend and set EMAIL_FROM (steps in the README). Order
                    codes are always shown on each order page too.
                  </p>
                ) : null}
                {!data.emailHealth.configured ? (
                  <p className="mt-1">
                    No email provider key or EMAIL_FROM is set, so emails are
                    stored as SIMULATED.
                  </p>
                ) : null}
                {data.emailHealth.lastFailure ? (
                  <p className="mt-1 text-clay/80">
                    Last failure {formatDateTimeLagos(data.emailHealth.lastFailure.at)}
                    {data.emailHealth.lastFailure.error
                      ? `: ${data.emailHealth.lastFailure.error}`
                      : ""}
                  </p>
                ) : null}
              </div>
            ) : null}
            <div className="table-wrap mt-3 bg-white/60">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Queued</th>
                    <th>Order</th>
                    <th>Channel / event</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {(data.notifications ?? []).length === 0 ? (
                    <tr>
                      <td colSpan={4} className="text-ink/45">
                        No order notifications yet. Paid, accepted, ready and
                        refunded events will appear here.
                      </td>
                    </tr>
                  ) : (
                    (data.notifications ?? []).map((notification) => (
                      <tr key={notification.id}>
                        <td className="text-xs">
                          {formatDateTimeLagos(notification.createdAt)}
                          {notification.sentAt ? (
                            <p className="mt-1 text-[10px] text-ink/40">
                              sent {formatDateTimeLagos(notification.sentAt)}
                            </p>
                          ) : null}
                        </td>
                        <td>
                          <Link
                            href={`/o/${notification.reference}`}
                            className="font-mono text-xs text-forest"
                          >
                            {notification.reference}
                          </Link>
                          <p className="mt-1 text-[11px] text-ink/40">
                            {notification.recipient}
                          </p>
                        </td>
                        <td className="text-xs">
                          {notification.channel.toLowerCase()} ·{" "}
                          {notification.event.toLowerCase()}
                          {notification.provider ? (
                            <p className="mt-1 text-[10px] text-ink/40">
                              {notification.provider} · attempt{" "}
                              {notification.attempts}
                            </p>
                          ) : null}
                        </td>
                        <td>
                          <span
                            className={
                              notification.status === "SENT"
                                ? "pill border-leaf/30 bg-leaf/10 text-forest"
                                : notification.status === "SIMULATED"
                                  ? "pill border-gold/40 bg-gold/10 text-[#7c5c1d]"
                                  : notification.status === "FAILED"
                                    ? "pill border-clay/30 bg-clay/5 text-clay"
                                    : "pill border-ink/15 bg-ink/5 text-ink/55"
                            }
                          >
                            {notification.status.toLowerCase()}
                          </span>
                          {notification.error ? (
                            <p className="mt-1 max-w-[220px] text-[10px] leading-4 text-ink/40">
                              {notification.error}
                            </p>
                          ) : null}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      ) : null}

      {tab === "delivery" ? (
        <AdminDeliveryPanel
          vendors={data.vendors.map((vendor) => ({
            id: vendor.id,
            name: vendor.name,
          }))}
          banks={banks}
          onNotice={(message) => setNotice(message)}
          onError={(message) => setError(message)}
        />
      ) : null}

      {tab === "kitchens" ? (
        <section className="mt-6 space-y-6">
          <AdminStaffPanel
            staff={data.staff}
            sessions={data.sessions}
            vendors={data.vendors.map((vendor) => ({
              id: vendor.id,
              name: vendor.name,
              slug: vendor.slug,
            }))}
            onChanged={async (message) => {
              setNotice(message);
              await load(false);
            }}
            onError={(message) => setError(message)}
          />

          <CreateVendorForm
            banks={banks}
            onCreated={async (message) => {
              setNotice(message);
              await load(false);
            }}
          />

          <div className="grid gap-5 lg:grid-cols-2">
            {data.vendors.map((vendor) => (
              <VendorCard
                key={vendor.id}
                vendor={vendor}
                onToggle={() => toggleVendor(vendor)}
                onToggleItem={toggleItem}
                onMenuAdded={async (message) => {
                  setNotice(message);
                  await load(false);
                }}
                onError={(message) => setError(message)}
              />
            ))}
          </div>
        </section>
      ) : null}

      {tab === "settlements" ? (
        <SettlementsPanel
          data={data}
          banks={banks}
          bankSource={bankSource}
          onChanged={async (message) => {
            setNotice(message);
            await load(false);
          }}
          onError={(message) => setError(message)}
        />
      ) : null}

      {tab === "settings" ? (
        <SettingsPanel
          data={data}
          onSaved={async (message) => {
            setNotice(message);
            await load(false);
          }}
          onError={(message) => setError(message)}
        />
      ) : null}
    </div>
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
    <div className="card p-5">
      <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-ink/45">
        {label}
      </p>
      <p className="mt-2 font-display text-2xl text-forest">{value}</p>
      <p className="mt-1 text-xs text-ink/45">{note}</p>
    </div>
  );
}

function VendorCard({
  vendor,
  onToggle,
  onToggleItem,
  onMenuAdded,
  onError,
}: {
  vendor: AdminVendor;
  onToggle: () => void;
  onToggleItem: (item: MenuItem) => void;
  onMenuAdded: (message: string) => void;
  onError: (message: string) => void;
}) {
  const [name, setName] = useState("");
  const [priceNaira, setPriceNaira] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState("Mains");
  const [imageUrl, setImageUrl] = useState("");
  const [saving, setSaving] = useState(false);
  const [modItemId, setModItemId] = useState<string | null>(null);
  const [modName, setModName] = useState("");
  const [modPrice, setModPrice] = useState("");
  const [modSaving, setModSaving] = useState(false);
  const [opensAt, setOpensAt] = useState(minutesToTimeInput(vendor.opensAtMinutes));
  const [closesAt, setClosesAt] = useState(minutesToTimeInput(vendor.closesAtMinutes));
  const [hoursSaving, setHoursSaving] = useState(false);

  async function saveHours(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const opens = opensAt ? parseTimeInput(opensAt) : null;
    const closes = closesAt ? parseTimeInput(closesAt) : null;
    if ((opens === null) !== (closes === null)) {
      onError("Set both an opening and a closing time, or clear both.");
      return;
    }
    setHoursSaving(true);
    try {
      const response = await fetch(`/api/admin/vendors/${vendor.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ opensAtMinutes: opens, closesAtMinutes: closes }),
      });
      const body = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        onError(body.error ?? "Could not save the opening hours.");
        return;
      }
      onMenuAdded(opens === null ? `Opening hours cleared for ${vendor.name}.` : `Opening hours saved for ${vendor.name}.`);
    } catch {
      onError("Network error while saving the opening hours.");
    } finally {
      setHoursSaving(false);
    }
  }

  async function addItem(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    try {
      const response = await fetch(`/api/admin/vendors/${vendor.id}/menu`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          description: description || undefined,
          category: category.trim() || "Mains",
          imageUrl: imageUrl.trim() || undefined,
          priceKobo: nairaToKobo(Number(priceNaira)),
        }),
      });
      const body = (await response.json().catch(() => ({}))) as {
        error?: string;
        item?: MenuItem;
      };
      if (!response.ok) {
        onError(body.error ?? "Could not add the item.");
        return;
      }
      setName("");
      setPriceNaira("");
      setDescription("");
      setImageUrl("");
      onMenuAdded(`${body.item?.name ?? "Item"} added to ${vendor.name}.`);
    } catch {
      onError("Network error while adding the item.");
    } finally {
      setSaving(false);
    }
  }

  async function addModifier(event: React.FormEvent<HTMLFormElement>, item: MenuItem) {
    event.preventDefault();
    if (!modName.trim()) return;
    setModSaving(true);
    try {
      const response = await fetch(`/api/admin/menu/${item.id}/modifiers`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: modName.trim(),
          priceKobo: modPrice.trim() ? nairaToKobo(Number(modPrice)) : 0,
        }),
      });
      const body = (await response.json().catch(() => ({}))) as {
        error?: string;
        modifier?: { name: string };
      };
      if (!response.ok) {
        onError(body.error ?? "Could not add the option.");
        return;
      }
      setModName("");
      setModPrice("");
      setModItemId(null);
      onMenuAdded(`${body.modifier?.name ?? "Option"} added to ${item.name}.`);
    } catch {
      onError("Network error while adding the option.");
    } finally {
      setModSaving(false);
    }
  }

  return (
    <div className="card p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-lg text-forest">{vendor.name}</h3>
            <span
              className={
                vendor.isOpen
                  ? "pill border-leaf/30 bg-leaf/10 text-forest"
                  : "pill border-ink/15 bg-ink/5 text-ink/45"
              }
            >
              {vendor.isOpen ? "open" : "closed"}
            </span>
          </div>
          <p className="mt-1 text-xs text-ink/45">
            /v/{vendor.slug} · {vendor.location}
          </p>
          <p className="mt-1 text-[11px] text-ink/40">
            Payout:{" "}
            {vendor.payoutAccountNumber
              ? `${vendor.payoutAccountName ?? "no name"} · ${vendor.payoutBankCode} / ${vendor.payoutAccountNumber}`
              : "not set"}
            {vendor.splitReferenceCode ? " · split enabled" : ""}
          </p>
          <form onSubmit={saveHours} className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-ink/50">
            <span>Hours (Lagos):</span>
            <input
              type="time"
              className="field w-28 py-1"
              value={opensAt}
              onChange={(event) => setOpensAt(event.target.value)}
              aria-label="Opens at"
            />
            <span>to</span>
            <input
              type="time"
              className="field w-28 py-1"
              value={closesAt}
              onChange={(event) => setClosesAt(event.target.value)}
              aria-label="Closes at"
            />
            <button type="submit" className="btn-ghost btn-small" disabled={hoursSaving}>
              {hoursSaving ? "Saving" : "Save hours"}
            </button>
          </form>
        </div>
        <button type="button" className="btn-ghost btn-small" onClick={onToggle}>
          {vendor.isOpen ? "Close" : "Open"}
        </button>
      </div>

      <ul className="mt-4 divide-y divide-ink/5 rounded-xl border border-ink/10">
        {vendor.menuItems.length === 0 ? (
          <li className="p-3 text-xs text-ink/40">No menu items.</li>
        ) : (
          vendor.menuItems.map((item) => (
            <li key={item.id} className="p-3">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-sm text-ink/80">{item.name}</p>
                  <p className="font-mono text-[11px] text-ink/45">
                    {formatNaira(item.priceKobo)} · {item.category}
                    {item.modifiers.length > 0
                      ? ` · ${item.modifiers.map((mod) => mod.name).join(", ")}`
                      : ""}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setModItemId(modItemId === item.id ? null : item.id)
                    }
                    className="btn-ghost btn-small"
                  >
                    + option
                  </button>
                  <button
                    type="button"
                    onClick={() => onToggleItem(item)}
                    className={
                      item.available
                        ? "pill border-leaf/30 bg-leaf/10 text-forest"
                        : "pill border-clay/30 bg-clay/5 text-clay"
                    }
                  >
                    {item.available ? "available" : "sold out"}
                  </button>
                </div>
              </div>
              {modItemId === item.id ? (
                <form
                  onSubmit={(event) => void addModifier(event, item)}
                  className="mt-3 grid gap-2 sm:grid-cols-[1.4fr_0.8fr_auto]"
                >
                  <input
                    className="field"
                    value={modName}
                    onChange={(event) => setModName(event.target.value)}
                    placeholder="Option name (e.g. No pepper)"
                    required
                    minLength={2}
                    maxLength={60}
                  />
                  <input
                    className="field"
                    value={modPrice}
                    onChange={(event) =>
                      setModPrice(event.target.value.replace(/[^\d.]/g, ""))
                    }
                    placeholder="Extra ₦ (blank = free)"
                    inputMode="decimal"
                  />
                  <button
                    type="submit"
                    className="btn-primary"
                    disabled={modSaving}
                  >
                    {modSaving ? "Adding…" : "Add option"}
                  </button>
                </form>
              ) : null}
            </li>
          ))
        )}
      </ul>

      <form onSubmit={addItem} className="mt-4 grid gap-2 sm:grid-cols-[1.4fr_0.8fr_auto]">
        <input
          className="field"
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="New menu item"
          required
          minLength={2}
          maxLength={80}
        />
        <input
          className="field"
          value={priceNaira}
          onChange={(event) => setPriceNaira(event.target.value.replace(/[^\d.]/g, ""))}
          placeholder="Price ₦"
          inputMode="decimal"
          required
        />
        <button type="submit" className="btn-primary" disabled={saving}>
          {saving ? "Adding…" : "Add"}
        </button>
        <input
          className="field sm:col-span-3"
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          placeholder="Description (optional)"
          maxLength={200}
        />
        <input
          className="field sm:col-span-2"
          value={category}
          onChange={(event) => setCategory(event.target.value)}
          placeholder="Category (e.g. Rice dishes)"
          maxLength={40}
        />
        <input
          className="field"
          value={imageUrl}
          onChange={(event) => setImageUrl(event.target.value)}
          placeholder="Photo URL (optional)"
          inputMode="url"
        />
      </form>
    </div>
  );
}

function CreateVendorForm({
  banks,
  onCreated,
}: {
  banks: Bank[];
  onCreated: (message: string) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [location, setLocation] = useState("");
  const [pin, setPin] = useState("123456");
  const [bankCode, setBankCode] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [splitReferenceCode, setSplitReferenceCode] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const response = await fetch("/api/admin/vendors", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          location,
          prepMinutes: 15,
          pin,
          ...(bankCode && accountNumber
            ? { payoutBankCode: bankCode, payoutAccountNumber: accountNumber }
            : {}),
          ...(splitReferenceCode ? { splitReferenceCode } : {}),
        }),
      });
      const body = (await response.json().catch(() => ({}))) as {
        error?: string;
        simulatedNameCheck?: boolean;
      };
      if (!response.ok) {
        setError(body.error ?? "Could not create the kitchen.");
        return;
      }
      setName("");
      setLocation("");
      setBankCode("");
      setAccountNumber("");
      setSplitReferenceCode("");
      setOpen(false);
      await onCreated(
        body.simulatedNameCheck
          ? "Kitchen created. Bank name check is SIMULATED in test mode."
          : "Kitchen created."
      );
    } catch {
      setError("Network error while creating the kitchen.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="card p-5">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h2 className="text-lg text-forest">Add a kitchen</h2>
          <p className="mt-1 text-xs text-ink/45">
            Creates the vendor, PIN login and optional payout account.
          </p>
        </div>
        <button type="button" className="btn-ghost btn-small" onClick={() => setOpen((value) => !value)}>
          {open ? "Hide" : "New kitchen"}
        </button>
      </div>

      {open ? (
        <form onSubmit={submit} className="mt-5 grid gap-3 sm:grid-cols-2">
          <div>
            <label className="label">Kitchen name</label>
            <input className="field" value={name} onChange={(event) => setName(event.target.value)} required minLength={2} />
          </div>
          <div>
            <label className="label">Location</label>
            <input className="field" value={location} onChange={(event) => setLocation(event.target.value)} placeholder="Faculty of Technology" required />
          </div>
          <div>
            <label className="label">6-digit PIN</label>
            <input
              className="field font-mono"
              value={pin}
              onChange={(event) => setPin(event.target.value.replace(/\D/g, "").slice(0, 6))}
              pattern="\d{6}"
              required
            />
          </div>
          <div>
            <label className="label">Bank</label>
            <select className="field" value={bankCode} onChange={(event) => setBankCode(event.target.value)}>
              <option value="">No payout account</option>
              {banks.map((bank) => (
                <option key={bank.code} value={bank.code}>
                  {bank.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">10-digit account number</label>
            <input
              className="field font-mono"
              value={accountNumber}
              onChange={(event) => setAccountNumber(event.target.value.replace(/\D/g, "").slice(0, 10))}
              disabled={!bankCode}
            />
          </div>
          <div>
            <label className="label">Split reference (optional)</label>
            <input className="field font-mono" value={splitReferenceCode} onChange={(event) => setSplitReferenceCode(event.target.value)} />
          </div>
          {error ? (
            <p className="rounded-xl border border-clay/30 bg-clay/5 p-3 text-xs text-clay sm:col-span-2">
              {error}
            </p>
          ) : null}
          <div className="sm:col-span-2">
            <button type="submit" className="btn-primary" disabled={saving || (Boolean(bankCode) !== Boolean(accountNumber))}>
              {saving ? "Creating…" : "Create kitchen"}
            </button>
          </div>
        </form>
      ) : null}
    </div>
  );
}

function SettlementsPanel({
  data,
  banks,
  bankSource,
  onChanged,
  onError,
}: {
  data: Overview;
  banks: Bank[];
  bankSource: "novac" | "fallback" | "none";
  onChanged: (message: string) => Promise<void>;
  onError: (message: string) => void;
}) {
  const [running, setRunning] = useState(false);
  const [checkBank, setCheckBank] = useState(banks[0]?.code ?? "058");
  const [checkAccount, setCheckAccount] = useState("");
  const [checkResult, setCheckResult] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    if (banks.length === 0) return;
    if (!banks.some((bank) => bank.code === checkBank)) {
      setCheckBank(banks[0].code);
    }
  }, [banks, checkBank]);
  const [results, setResults] = useState<
    Array<{
      vendorName: string;
      amountKobo: number;
      status: string | null;
      simulated: boolean;
      error: string | null;
    }>
  >([]);

  async function run() {
    if (!window.confirm("Run the settlement batch for all vendors?")) return;
    setRunning(true);
    setResults([]);
    try {
      const response = await fetch("/api/admin/payouts/run", { method: "POST" });
      const body = (await response.json().catch(() => ({}))) as {
        error?: string;
        results?: Array<{
          vendorName: string;
          amountKobo: number;
          status: string | null;
          simulated: boolean;
          error: string | null;
        }>;
      };
      if (!response.ok) {
        onError(body.error ?? "The payout run failed.");
        return;
      }
      const rows = body.results ?? [];
      setResults(rows);
      const simulated = rows.filter((row) => row.simulated).length;
      await onChanged(
        simulated > 0
          ? `Settlement run finished. ${simulated} batch${simulated === 1 ? "" : "es"} recorded SIMULATED in test mode.`
          : "Settlement run finished."
      );
    } catch {
      onError("Network error during the payout run.");
    } finally {
      setRunning(false);
    }
  }

  async function nameCheck(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setChecking(true);
    setCheckResult(null);
    try {
      const response = await fetch("/api/admin/name-check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bankCode: checkBank, accountNumber: checkAccount }),
      });
      const body = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        simulated?: boolean;
        accountName?: string;
        error?: string;
        warning?: string;
      };
      if (!response.ok || !body.ok) {
        setCheckResult(body.error ?? "Name check failed.");
        return;
      }
      setCheckResult(
        body.simulated
          ? `SIMULATED name check: ${body.accountName}. ${body.warning ?? ""}`
          : `Verified name: ${body.accountName}`
      );
    } catch {
      setCheckResult("Network error during the name check.");
    } finally {
      setChecking(false);
    }
  }

  return (
    <section className="mt-6 space-y-6">
      <div className="card p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-lg text-forest">Daily settlement</h2>
            <p className="mt-1 max-w-xl text-xs leading-5 text-ink/50">
              Batches every collected order that is not yet paid out and was not
              already settled by a split. The vendor receives the subtotal; the
              platform fee stays with Nosh. A bank name check runs before every
              transfer.
            </p>
            <p className="mt-2 text-sm font-semibold text-forest">
              Awaiting settlement: {formatNaira(data.stats.unpaidPayoutsKobo)}
            </p>
          </div>
          <button type="button" className="btn-primary" onClick={run} disabled={running}>
            {running ? "Running payouts…" : "Run payout batch"}
          </button>
        </div>

        {results.length > 0 ? (
          <ul className="mt-4 divide-y divide-ink/5 rounded-xl border border-ink/10">
            {results.map((result, index) => (
              <li key={`${result.vendorName}-${index}`} className="flex items-center justify-between gap-3 p-3 text-sm">
                <span>{result.vendorName}</span>
                <span className="font-mono text-xs">{formatNaira(result.amountKobo)}</span>
                <span
                  className={
                    result.simulated
                      ? "pill border-gold/40 bg-gold/10 text-[#7c5c1d]"
                      : result.error
                        ? "pill border-clay/30 bg-clay/5 text-clay"
                        : "pill border-leaf/30 bg-leaf/10 text-forest"
                  }
                >
                  {result.simulated ? "simulated" : (result.status ?? "skipped").toLowerCase()}
                </span>
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      <div className="grid gap-5 lg:grid-cols-[1fr_1.2fr]">
        <div className="card p-5">
          <h2 className="text-lg text-forest">Bank name check</h2>
          <p className="mt-1 text-xs text-ink/45">
            Tests the Novac account-name endpoint. Source:{" "}
            {bankSource === "novac" ? "Novac bank list" : "static fallback list"}.
          </p>
          <form onSubmit={nameCheck} className="mt-4 space-y-3">
            <div>
              <label className="label">Bank</label>
              <select className="field" value={checkBank} onChange={(event) => setCheckBank(event.target.value)}>
                {banks.map((bank) => (
                  <option key={bank.code} value={bank.code}>
                    {bank.name} ({bank.code})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label">Account number</label>
              <input
                className="field font-mono"
                value={checkAccount}
                onChange={(event) => setCheckAccount(event.target.value.replace(/\D/g, "").slice(0, 10))}
                placeholder="0123456789"
                required
              />
            </div>
            <button type="submit" className="btn-ghost" disabled={checking || checkAccount.length !== 10}>
              {checking ? "Checking…" : "Check name"}
            </button>
          </form>
          {checkResult ? (
            <p className="mt-3 rounded-xl border border-ink/10 bg-paper/60 p-3 text-xs leading-5 text-ink/65">
              {checkResult}
            </p>
          ) : null}
        </div>

        <div>
          <h2 className="text-lg text-forest">Payout batches</h2>
          <div className="table-wrap mt-3 bg-white/60">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Batch</th>
                  <th>Vendor</th>
                  <th>Status</th>
                  <th className="text-right">Amount</th>
                </tr>
              </thead>
              <tbody>
                {data.payouts.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="text-ink/45">
                      No batches yet.
                    </td>
                  </tr>
                ) : (
                  data.payouts.map((payout) => (
                    <tr key={payout.id}>
                      <td>
                        <p className="font-mono text-[11px] text-forest">{payout.reference}</p>
                        <p className="mt-1 text-[10px] text-ink/40">
                          {payout.orderCount} orders · {formatTimeLagos(payout.createdAt)}
                        </p>
                      </td>
                      <td className="text-xs">{payout.vendorName}</td>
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
                          <p className="mt-1 max-w-[200px] text-[10px] leading-4 text-ink/40">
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
        </div>
      </div>
    </section>
  );
}

function SettingsPanel({
  data,
  onSaved,
  onError,
}: {
  data: Overview;
  onSaved: (message: string) => Promise<void>;
  onError: (message: string) => void;
}) {
  const [naira, setNaira] = useState(String(data.platformFee.kobo / 100));
  const [saving, setSaving] = useState(false);

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    try {
      const response = await fetch("/api/admin/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ platformFeeKobo: nairaToKobo(Number(naira)) }),
      });
      const body = (await response.json().catch(() => ({}))) as {
        error?: string;
      };
      if (!response.ok) {
        onError(body.error ?? "Could not save the fee.");
        return;
      }
      await onSaved(`Platform fee set to ${formatNaira(nairaToKobo(Number(naira)))}.`);
    } catch {
      onError("Network error while saving settings.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="mt-6 grid gap-5 lg:grid-cols-2">
      <div className="card p-5">
        <h2 className="text-lg text-forest">Platform fee</h2>
        <p className="mt-1 text-xs leading-5 text-ink/50">
          Added to every order total and kept by Nosh. The database setting
          overrides the env default. Stored as integer kobo.
        </p>
        <form onSubmit={save} className="mt-4 flex flex-wrap items-end gap-3">
          <div className="min-w-[140px] flex-1">
            <label className="label" htmlFor="platform-fee">
              Fee in naira
            </label>
            <input
              id="platform-fee"
              className="field font-mono"
              value={naira}
              onChange={(event) => setNaira(event.target.value.replace(/[^\d.]/g, ""))}
              inputMode="decimal"
              required
            />
          </div>
          <button type="submit" className="btn-primary" disabled={saving}>
            {saving ? "Saving…" : "Save fee"}
          </button>
        </form>
        <p className="mt-3 text-xs text-ink/45">
          Current: {data.platformFee.label} ({data.platformFee.kobo} kobo), from{" "}
          {data.platformFee.source === "setting" ? "the admin setting" : "PLATFORM_FEE_KOBO"}.
        </p>
      </div>

      <div className="card p-5 text-xs leading-6 text-ink/60">
        <h2 className="text-lg text-forest">Operational notes</h2>
        <ul className="mt-3 space-y-2">
          <li>
            <strong>Auto-reject:</strong> a PAID order with no vendor action after
            10 minutes is rejected and refunded. The rule runs on dashboard,
            order and admin page loads, and via the optional cron hook.
          </li>
          <li>
            <strong>Refunds:</strong> full amount, always against the verified
            payment. Test-mode refusals are recorded as SIMULATED.
          </li>
          <li>
            <strong>Payouts:</strong> gated by FEATURE_PAYOUTS. Test-mode refusals
            are recorded as SIMULATED and labelled.
          </li>
          <li>
            <strong>Split:</strong> gated by FEATURE_SPLIT and only used when the
            vendor has a split reference code.
          </li>
        </ul>
      </div>
    </section>
  );
}
