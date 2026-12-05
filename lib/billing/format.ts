// lib/billing/format.ts
// Display helpers for the subscription UI. Amounts always come from PLANS.
/** "2 990 Ft": grouped by hand because hu-HU Intl skips grouping for 4-digit numbers. */
export const formatHuf = (amount: number): string => `${String(Math.round(amount)).replace(/\B(?=(\d{3})+(?!\d))/g, "\u00A0")}\u00A0Ft`;

/** "2026. december 12." / "December 12, 2026" in Budapest time; no suffix concatenation anywhere. */
export function formatBillingDate(iso: string, language: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat(language.startsWith("hu") ? "hu-HU" : "en-GB", {
    timeZone: "Europe/Budapest",
    year: "numeric",
    month: "long",
    day: "numeric",
  }).format(d);
}

/** Usage tone: blue below 80%, amber at 80% and above, red at the limit. Neutral blue whenever limits are not enforced. */
export function meterTone(used: number, limit: number | null, enforced: boolean): "blue" | "amber" | "red" {
  if (!enforced || limit === null || limit <= 0) return "blue";
  if (used >= limit) return "red";
  return used / limit >= 0.8 ? "amber" : "blue";
}
