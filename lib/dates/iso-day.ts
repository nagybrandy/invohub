// lib/dates/iso-day.ts
// Time-zone-proof YYYY-MM-DD helpers for the composer: the arithmetic parses
// Y-M-D and works on Date.UTC on both sides, so no local offset or DST shift
// can move a date by a day.

const BUDAPEST_DAY = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Budapest",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** Today's calendar date in Hungary (what an invoice issued now is dated). */
export function todayBudapestIso(now: Date = new Date()): string {
  return BUDAPEST_DAY.format(now);
}

/** `base` (YYYY-MM-DD) plus `days` calendar days. */
export function addDaysIso(base: string, days: number): string {
  const [y, m, d] = base.slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}
