import type { OrderItemView } from "@/lib/order-view";

export interface ReorderMenuItem {
  id: string;
  name: string;
  priceKobo: number;
  available: boolean;
  modifiers: Array<{
    id: string;
    name: string;
    priceKobo: number;
    available: boolean;
  }>;
}

export interface ReorderLine {
  menuItemId: string;
  quantity: number;
  modifierIds: string[];
}

export interface ReorderCart {
  lines: ReorderLine[];
  dropped: string[];
  changedOptions: string[];
  subtotalKobo: number;
}

/**
 * Rebuild a cart from a past order using today's menu. Prices always come
 * from the current menu, never the stored snapshot; unavailable dishes are
 * dropped and unavailable options are removed rather than silently priced.
 */
export function buildReorderCart(
  orderItems: OrderItemView[],
  menu: ReorderMenuItem[]
): ReorderCart {
  const menuById = new Map(menu.map((item) => [item.id, item]));
  const lines: ReorderLine[] = [];
  const dropped: string[] = [];
  const changedOptions: string[] = [];
  let subtotalKobo = 0;

  for (const orderItem of orderItems) {
    const menuItem = menuById.get(orderItem.menuItemId);
    if (!menuItem || !menuItem.available) {
      dropped.push(orderItem.name);
      continue;
    }

    const modifierById = new Map(
      menuItem.modifiers.map((modifier) => [modifier.id, modifier])
    );
    const modifierIds: string[] = [];
    for (const stored of orderItem.modifiers) {
      const modifier = modifierById.get(stored.modifierId);
      if (!modifier || !modifier.available) {
        changedOptions.push(`${orderItem.name}: ${stored.name}`);
        continue;
      }
      if (!modifierIds.includes(modifier.id)) modifierIds.push(modifier.id);
    }

    const quantity = Math.max(1, Math.min(20, Math.trunc(orderItem.quantity)));
    const unitPriceKobo =
      menuItem.priceKobo +
      modifierIds.reduce(
        (sum, modifierId) => sum + (modifierById.get(modifierId)?.priceKobo ?? 0),
        0
      );
    subtotalKobo += unitPriceKobo * quantity;
    lines.push({ menuItemId: menuItem.id, quantity, modifierIds });
  }

  return { lines, dropped, changedOptions, subtotalKobo };
}
