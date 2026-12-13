"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { clearMyOrders, loadMyOrders, type MyOrderEntry } from "@/lib/my-orders";
import { formatNaira } from "@/lib/money";
import { formatDateTimeLagos } from "@/lib/time";

interface OrderStatusRow extends MyOrderEntry {
  status: string;
}

const STATUS_LABELS: Record<string, string> = {
  AWAITING_PAYMENT: "Awaiting payment",
  PAID: "Paid",
  ACCEPTED: "Accepted",
  READY: "Ready",
  COLLECTED: "Collected",
  EXPIRED: "Not collected",
  REJECTED: "Rejected",
  REFUNDED: "Refunded",
  PAYMENT_FAILED: "Payment failed",
  ABANDONED: "Abandoned",
};

export function MyOrders() {
  const [rows, setRows] = useState<OrderStatusRow[] | null>(null);

  useEffect(() => {
    const entries = loadMyOrders();
    if (entries.length === 0) {
      setRows([]);
      return;
    }
    let cancelled = false;
    Promise.allSettled(
      entries.map(async (entry) => {
        const response = await fetch(
          `/api/orders/${encodeURIComponent(entry.reference)}`,
          { cache: "no-store" }
        );
        if (!response.ok) return { ...entry, status: "saved" };
        const data = (await response.json()) as {
          order?: {
            status?: string;
            totalKobo?: number;
            vendor?: { name?: string };
          };
        };
        return {
          ...entry,
          vendorName: data.order?.vendor?.name ?? entry.vendorName,
          totalKobo: data.order?.totalKobo ?? entry.totalKobo,
          status: data.order?.status ?? "saved",
        };
      })
    ).then((results) => {
      if (cancelled) return;
      setRows(
        results.map((result, index) =>
          result.status === "fulfilled"
            ? result.value
            : { ...entries[index], status: "saved" }
        )
      );
    });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!rows || rows.length === 0) return null;

  return (
    <section id="my-orders" className="shell scroll-mt-20" aria-labelledby="my-orders-heading">
      <div className="card p-6 sm:p-8">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="eyebrow">On this device</p>
            <h2 id="my-orders-heading" className="mt-2 text-2xl text-forest">
              Your orders
            </h2>
          </div>
          <button
            type="button"
            className="btn-ghost btn-small"
            onClick={() => {
              clearMyOrders();
              setRows([]);
            }}
          >
            Clear list
          </button>
        </div>
        <ul className="mt-5 divide-y divide-ink/10">
          {rows.map((row) => (
            <li key={row.reference} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="min-w-0">
                <p className="font-semibold text-ink">{row.vendorName}</p>
                <p className="mt-0.5 text-xs text-ink/50">
                  <span className="font-mono">{row.reference}</span> · {formatDateTimeLagos(row.at)}
                </p>
              </div>
              <div className="flex items-center gap-3">
                <span className="pill border-ink/15 bg-ink/5 text-ink/60">
                  {STATUS_LABELS[row.status] ?? row.status}
                </span>
                <span className="font-mono text-xs text-ink/60">{formatNaira(row.totalKobo)}</span>
                <Link href={`/o/${row.reference}`} className="btn-ghost btn-small no-underline">
                  View
                </Link>
              </div>
            </li>
          ))}
        </ul>
        <p className="mt-4 text-[11px] leading-5 text-ink/40">
          Saved only in this browser, no account needed. Your tracking link always works.
        </p>
      </div>
    </section>
  );
}
