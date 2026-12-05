// lib/webshop/hu-tax-number.ts
// Local (no network) HU adószám check: 8-1-2 digits, CDV checksum on the
// first 8 digits (weights 9,7,3,1,9,7,3 over the first seven).
const WEIGHTS = [9, 7, 3, 1, 9, 7, 3];

export type ParsedHuTaxNumber = { ok: true; normalized: string } | { ok: false };

export function parseHuTaxNumber(raw: string): ParsedHuTaxNumber {
  const digits = raw.replace(/[\s-]/g, "");
  if (!/^\d{11}$/.test(digits)) return { ok: false };
  const sum = WEIGHTS.reduce((acc, w, i) => acc + w * Number(digits[i]), 0);
  const check = (10 - (sum % 10)) % 10;
  if (check !== Number(digits[7])) return { ok: false };
  return { ok: true, normalized: `${digits.slice(0, 8)}-${digits[8]}-${digits.slice(9)}` };
}

/**
 * Owner decision "Companies only": NAV name/address are auto-filled only for
 * companies. An 8xxxxxxx base number is derived from a natural person's tax
 * id, i.e. an egyéni vállalkozó (EV) or other private person.
 * TODO(needs-human-review): confirm this heuristic; NAV queryTaxpayer does not
 * return an explicit EV flag.
 */
export function isSoleProprietorTaxNumber(raw: string): boolean {
  return raw.replace(/[\s-]/g, "").startsWith("8");
}
