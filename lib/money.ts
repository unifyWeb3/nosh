/**
 * Money boundary rules.
 *
 * Storage is always integer kobo. Novac's API takes and returns naira
 * (major units, decimals allowed). These are the only conversion functions
 * the app should use.
 */

export function koboToNaira(kobo: number): number {
  if (!Number.isFinite(kobo)) {
    throw new Error(`Invalid kobo amount: ${kobo}`);
  }
  // Round to 2 decimal places without accumulating float error.
  return Math.round(kobo) / 100;
}

export function nairaToKobo(naira: number): number {
  if (!Number.isFinite(naira)) {
    throw new Error(`Invalid naira amount: ${naira}`);
  }
  return Math.round(naira * 100);
}

export function formatNaira(kobo: number, opts?: { withDecimals?: boolean }): string {
  const naira = koboToNaira(kobo);
  return new Intl.NumberFormat("en-NG", {
    style: "currency",
    currency: "NGN",
    minimumFractionDigits: opts?.withDecimals ? 2 : 0,
    maximumFractionDigits: opts?.withDecimals ? 2 : 0,
  }).format(naira);
}

export function formatNairaCompact(kobo: number): string {
  const naira = koboToNaira(kobo);
  if (naira >= 1_000_000) {
    return `₦${(naira / 1_000_000).toFixed(1).replace(/\.0$/, "")}m`;
  }
  if (naira >= 10_000) {
    return `₦${Math.round(naira / 1_000)}k`;
  }
  return formatNaira(kobo);
}
