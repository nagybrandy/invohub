// lib/bank/money.ts
// Decimal-string <-> integer minor units (2 decimals). No float parsing of
// bank amounts; comparisons are exact integer comparisons.

/** "-1234.50" -> -123450. Returns null for malformed input or more than 2 significant decimals. */
export function toMinor(value: string): number | null {
  const m = /^(-?)(\d+)(?:\.(\d*))?$/.exec(value.trim());
  if (!m) return null;
  const frac = m[3] ?? "";
  if (frac.length > 2 && /[1-9]/.test(frac.slice(2))) return null;
  const minor = Number(m[2]) * 100 + Number((frac + "00").slice(0, 2));
  if (!Number.isSafeInteger(minor)) return null;
  return m[1] === "-" ? -minor : minor;
}

/** -123450 -> "-1234.50" */
export function fromMinor(minor: number): string {
  const sign = minor < 0 ? "-" : "";
  const abs = Math.abs(minor);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}

/** Invoice totals are floats in the domain model; round once at the boundary. */
export function numberToMinor(n: number): number {
  return Math.round(n * 100);
}
