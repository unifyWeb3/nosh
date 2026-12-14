"use client";

import { useState } from "react";
import { formatDateTimeLagos } from "@/lib/time";

export interface StaffRow {
  id: string;
  name: string;
  phone: string;
  role: string;
  kitchens: Array<{ id: string; name: string; slug: string }>;
}

export interface SessionRow {
  id: string;
  staffId: string;
  staffName: string;
  staffPhone: string;
  vendorId: string;
  vendorName: string;
  createdAt: string;
  expiresAt: string;
}

export function AdminStaffPanel({
  staff,
  sessions,
  vendors,
  onChanged,
  onError,
}: {
  staff: StaffRow[];
  sessions: SessionRow[];
  vendors: Array<{ id: string; name: string; slug: string }>;
  onChanged: (message: string) => Promise<void> | void;
  onError: (message: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [pin, setPin] = useState("123456");
  const [role, setRole] = useState<"OWNER" | "STAFF">("STAFF");
  const [vendorIds, setVendorIds] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  function toggleVendor(id: string) {
    setVendorIds((current) =>
      current.includes(id)
        ? current.filter((entry) => entry !== id)
        : [...current, id]
    );
  }

  async function createStaff(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (vendorIds.length === 0) {
      onError("Select at least one kitchen for this account.");
      return;
    }
    setSaving(true);
    try {
      const response = await fetch("/api/admin/staff", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, phone, pin, role, vendorIds }),
      });
      const body = (await response.json().catch(() => ({}))) as {
        error?: string;
      };
      if (!response.ok) {
        onError(body.error ?? "Could not create the staff account.");
        return;
      }
      setName("");
      setPhone("");
      setPin("123456");
      setRole("STAFF");
      setVendorIds([]);
      setOpen(false);
      await onChanged(`${name} can now sign in to the vendor console.`);
    } catch {
      onError("Network error while creating the staff account.");
    } finally {
      setSaving(false);
    }
  }

  async function resetPin(row: StaffRow) {
    const next = window.prompt(
      `New 6-digit PIN for ${row.name}. Their current sessions will end.`,
      ""
    );
    if (!next) return;
    if (!/^\d{6}$/.test(next)) {
      onError("PIN must be exactly 6 digits.");
      return;
    }
    setBusyId(row.id);
    try {
      const response = await fetch(`/api/admin/staff/${row.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin: next }),
      });
      const body = (await response.json().catch(() => ({}))) as {
        error?: string;
      };
      if (!response.ok) {
        onError(body.error ?? "Could not reset the PIN.");
        return;
      }
      await onChanged(`PIN reset for ${row.name}. Their sessions were ended.`);
    } catch {
      onError("Network error while resetting the PIN.");
    } finally {
      setBusyId(null);
    }
  }

  async function endStaffSessions(row: StaffRow) {
    setBusyId(row.id);
    try {
      const response = await fetch(`/api/admin/staff/${row.id}/sessions`, {
        method: "DELETE",
      });
      if (!response.ok) {
        onError("Could not end the sessions.");
        return;
      }
      await onChanged(`Signed ${row.name} out of every device.`);
    } catch {
      onError("Network error while ending sessions.");
    } finally {
      setBusyId(null);
    }
  }

  async function endSession(row: SessionRow) {
    setBusyId(row.id);
    try {
      const response = await fetch(`/api/admin/sessions/${row.id}`, {
        method: "DELETE",
      });
      if (!response.ok) {
        onError("Could not end that session.");
        return;
      }
      await onChanged(`Ended ${row.staffName}'s session.`);
    } catch {
      onError("Network error while ending the session.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="card p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-lg text-forest">Staff and sessions</h2>
          <p className="mt-1 text-xs leading-5 text-ink/45">
            Kitchen staff sign in with a phone number and PIN. Owners can be
            linked to more than one kitchen and switch inside the console.
          </p>
        </div>
        <button
          type="button"
          className="btn-ghost btn-small"
          onClick={() => setOpen((value) => !value)}
        >
          {open ? "Hide" : "New staff"}
        </button>
      </div>

      {open ? (
        <form onSubmit={createStaff} className="mt-4 grid gap-3 sm:grid-cols-2">
          <div>
            <label className="label">Name</label>
            <input
              className="field"
              value={name}
              onChange={(event) => setName(event.target.value)}
              required
              minLength={2}
            />
          </div>
          <div>
            <label className="label">Phone</label>
            <input
              className="field"
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              placeholder="08012345678"
              inputMode="tel"
              required
            />
          </div>
          <div>
            <label className="label">6-digit PIN</label>
            <input
              className="field font-mono"
              value={pin}
              onChange={(event) =>
                setPin(event.target.value.replace(/\D/g, "").slice(0, 6))
              }
              pattern="\d{6}"
              required
            />
          </div>
          <div>
            <label className="label">Role</label>
            <select
              className="field"
              value={role}
              onChange={(event) =>
                setRole(event.target.value === "OWNER" ? "OWNER" : "STAFF")
              }
            >
              <option value="STAFF">Staff</option>
              <option value="OWNER">Owner</option>
            </select>
          </div>
          <fieldset className="sm:col-span-2">
            <legend className="label">Kitchens</legend>
            <div className="flex flex-wrap gap-2">
              {vendors.map((vendor) => (
                <label
                  key={vendor.id}
                  className={`cursor-pointer rounded-xl border px-3 py-2 text-xs ${
                    vendorIds.includes(vendor.id)
                      ? "border-forest bg-forest text-paper"
                      : "border-ink/15 bg-white/60 text-ink/65"
                  }`}
                >
                  <input
                    type="checkbox"
                    className="sr-only"
                    checked={vendorIds.includes(vendor.id)}
                    onChange={() => toggleVendor(vendor.id)}
                  />
                  {vendor.name}
                </label>
              ))}
            </div>
          </fieldset>
          <button
            type="submit"
            className="btn-primary sm:col-span-2"
            disabled={saving || vendorIds.length === 0}
          >
            {saving ? "Creating..." : "Create staff account"}
          </button>
        </form>
      ) : null}

      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <div>
          <h3 className="text-xs font-semibold uppercase tracking-[0.12em] text-ink/45">
            Accounts
          </h3>
          <ul className="mt-2 space-y-2">
            {staff.map((row) => (
              <li
                key={row.id}
                className="rounded-xl border border-ink/10 bg-white/60 p-3 text-xs"
              >
                <p className="font-semibold text-ink/80">
                  {row.name}{" "}
                  <span className="ml-1 rounded-full border border-ink/15 px-1.5 py-0.5 text-[10px] font-normal uppercase text-ink/45">
                    {row.role.toLowerCase()}
                  </span>
                </p>
                <p className="mt-0.5 font-mono text-[11px] text-ink/50">
                  {row.phone}
                </p>
                <p className="mt-1 text-[11px] text-ink/45">
                  {row.kitchens.map((kitchen) => kitchen.name).join(", ")}
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="btn-ghost btn-small"
                    onClick={() => void resetPin(row)}
                    disabled={busyId === row.id}
                  >
                    Reset PIN
                  </button>
                  <button
                    type="button"
                    className="btn-ghost btn-small"
                    onClick={() => void endStaffSessions(row)}
                    disabled={busyId === row.id}
                  >
                    End sessions
                  </button>
                </div>
              </li>
            ))}
            {staff.length === 0 ? (
              <li className="text-xs text-ink/40">
                No staff accounts yet. Create one above.
              </li>
            ) : null}
          </ul>
        </div>

        <div>
          <h3 className="text-xs font-semibold uppercase tracking-[0.12em] text-ink/45">
            Active sessions
          </h3>
          <ul className="mt-2 space-y-2">
            {sessions.map((row) => (
              <li
                key={row.id}
                className="rounded-xl border border-ink/10 bg-white/60 p-3 text-xs"
              >
                <p className="font-semibold text-ink/80">
                  {row.staffName} · {row.vendorName}
                </p>
                <p className="mt-0.5 text-[11px] text-ink/45">
                  Started {formatDateTimeLagos(row.createdAt)} · ends{" "}
                  {formatDateTimeLagos(row.expiresAt)}
                </p>
                <button
                  type="button"
                  className="btn-ghost btn-small mt-2"
                  onClick={() => void endSession(row)}
                  disabled={busyId === row.id}
                >
                  End session
                </button>
              </li>
            ))}
            {sessions.length === 0 ? (
              <li className="text-xs text-ink/40">No active sessions.</li>
            ) : null}
          </ul>
        </div>
      </div>
    </div>
  );
}
