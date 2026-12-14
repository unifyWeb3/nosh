/**
 * Account-free "my orders" store.
 *
 * Students check out as guests (name/phone/email at order time), so there is
 * no user account to hang a dashboard on yet. Instead every order this
 * browser placed or opened is remembered locally and surfaced as a My
 * Orders panel on the home page. The tracking link stays the source of
 * truth; this list is only a shortcut back to it. A real phone-OTP account
 * (history across devices, reorder, saved details) is the next step when
 * cross-device history matters, see DECISIONS.md.
 */

export interface MyOrderEntry {
  reference: string;
  vendorName: string;
  totalKobo: number;
  at: string;
}

export const MY_ORDERS_KEY = "nosh-my-orders";
const MAX_ENTRIES = 10;

export function rememberOrder(entry: MyOrderEntry): void {
  try {
    if (typeof window === "undefined") return;
    const current = loadMyOrders();
    const next = [
      entry,
      ...current.filter((item) => item.reference !== entry.reference),
    ].slice(0, MAX_ENTRIES);
    window.localStorage.setItem(MY_ORDERS_KEY, JSON.stringify(next));
  } catch {
    // Storage may be unavailable (private mode); tracking links still work.
  }
}

export function loadMyOrders(): MyOrderEntry[] {
  try {
    if (typeof window === "undefined") return [];
    const raw = window.localStorage.getItem(MY_ORDERS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is MyOrderEntry =>
        typeof item === "object" &&
        item !== null &&
        typeof (item as MyOrderEntry).reference === "string" &&
        typeof (item as MyOrderEntry).vendorName === "string" &&
        typeof (item as MyOrderEntry).totalKobo === "number" &&
        typeof (item as MyOrderEntry).at === "string"
    );
  } catch {
    return [];
  }
}

/** Order references for attaching guest history after sign in. */
export function rememberedOrderReferences(): string[] {
  return loadMyOrders().map((order) => order.reference);
}

export function clearMyOrders(): void {
  try {
    window.localStorage.removeItem(MY_ORDERS_KEY);
  } catch {
    // Ignore unavailable storage.
  }
}
