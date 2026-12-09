// lib/billing/month.ts
// The billing month is the Europe/Budapest calendar month, measured on
// server-side timestamps (never the client-chosen issue date).
const TZ = "Europe/Budapest";

function parts(ts: number) {
  const f = new Intl.DateTimeFormat("en-US", {
    timeZone: TZ,
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
  });
  const o: Record<string, number> = {};
  for (const p of f.formatToParts(new Date(ts))) if (p.type !== "literal") o[p.type] = Number(p.value);
  return o;
}

/** Offset of Budapest local time from UTC at an instant, in ms. */
function offsetAt(ts: number): number {
  const p = parts(ts);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ts / 1000) * 1000;
}

/** UTC instant of 00:00 Budapest time on the 1st of (year, month0). */
function budapestMonthStart(year: number, month0: number): Date {
  const guess = Date.UTC(year, month0, 1);
  return new Date(guess - offsetAt(guess - offsetAt(guess)));
}

/** [start, end) of the Budapest calendar month containing `now`. */
export function budapestMonthRange(now: Date = new Date()): { start: Date; end: Date } {
  const p = parts(now.getTime());
  const y = p.year;
  const m0 = p.month - 1;
  return { start: budapestMonthStart(y, m0), end: budapestMonthStart(m0 === 11 ? y + 1 : y, (m0 + 1) % 12) };
}
