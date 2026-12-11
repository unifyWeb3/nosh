/** Start of the current day in Africa/Lagos (WAT, UTC+1, no DST). */
export function startOfDayLagos(now = new Date()): Date {
  const lagos = new Date(now.getTime() + 60 * 60 * 1000);
  const year = lagos.getUTCFullYear();
  const month = lagos.getUTCMonth();
  const day = lagos.getUTCDate();
  return new Date(Date.UTC(year, month, day, 0, 0, 0) - 60 * 60 * 1000);
}

export function formatTimeLagos(value: string | Date): string {
  const date = typeof value === "string" ? new Date(value) : value;
  return new Intl.DateTimeFormat("en-NG", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    timeZone: "Africa/Lagos",
  }).format(date);
}

export function formatDateTimeLagos(value: string | Date): string {
  const date = typeof value === "string" ? new Date(value) : value;
  return new Intl.DateTimeFormat("en-NG", {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    timeZone: "Africa/Lagos",
  }).format(date);
}

export function relativeFromNow(value: string | Date, now = new Date()): string {
  const date = typeof value === "string" ? new Date(value) : value;
  const seconds = Math.round((now.getTime() - date.getTime()) / 1000);
  if (seconds < 45) return "just now";
  if (seconds < 3600) return `${Math.round(seconds / 60)} min ago`;
  if (seconds < 86400) return `${Math.round(seconds / 3600)} hr ago`;
  return formatDateTimeLagos(date);
}
