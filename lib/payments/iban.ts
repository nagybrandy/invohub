// lib/payments/iban.ts
// IBAN validation (ISO 13616 mod-97) and Hungarian BBAN -> IBAN conversion.
// Pure functions, no I/O. Used by the bank-transfer QR builders.

export type IbanErrorCode = "invalid_iban" | "invalid_hu_account";

export class IbanError extends Error {
  constructor(
    public readonly code: IbanErrorCode,
    message: string
  ) {
    super(message);
    this.name = "IbanError";
  }
}

/** Upper-case, whitespace removed. Does not validate. */
export function normalizeIban(raw: string): string {
  return raw.replace(/\s+/g, "").toUpperCase();
}

function mod97(numeric: string): number {
  let rem = 0;
  for (const ch of numeric) rem = (rem * 10 + Number(ch)) % 97;
  return rem;
}

/** Letters -> 10..35, digits unchanged. */
function expandLetters(s: string): string {
  let out = "";
  for (const ch of s) out += ch >= "A" && ch <= "Z" ? String(ch.charCodeAt(0) - 55) : ch;
  return out;
}

const HU_WEIGHTS = [9, 7, 3, 1];

/** Hungarian 9-7-3-1 weighted block check: digit sum must be divisible by 10. */
function huBlockOk(digits: string): boolean {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) sum += Number(digits[i]) * HU_WEIGHTS[i % 4];
  return sum % 10 === 0;
}

/** Block 1 (first 8 digits) and the remainder (8 or 16 digits) must each pass the check. */
function huBbanOk(bban: string): boolean {
  return huBlockOk(bban.slice(0, 8)) && huBlockOk(bban.slice(8));
}

export function isValidIban(raw: string | null | undefined): boolean {
  if (!raw) return false;
  const iban = normalizeIban(raw);
  if (!/^[A-Z]{2}[0-9]{2}[0-9A-Z]{11,30}$/.test(iban)) return false;
  if (iban.startsWith("HU") && iban.length !== 28) return false;
  if (iban.startsWith("HU") && !huBbanOk(iban.slice(4))) return false;
  const rearranged = iban.slice(4) + iban.slice(0, 4);
  return mod97(expandLetters(rearranged)) === 1;
}

/**
 * Hungarian account number (3x8 or 2x8 digits, dashes/spaces allowed) -> IBAN.
 * A 16-digit account is padded with eight trailing zeros (the standard
 * Hungarian practice for the third block).
 */
export function huAccountToIban(raw: string): string {
  const digits = raw.replace(/[\s-]/g, "");
  if (!/^[0-9]{16}$|^[0-9]{24}$/.test(digits)) {
    throw new IbanError("invalid_hu_account", "A magyar számlaszám 16 vagy 24 számjegy kell legyen.");
  }
  if (!huBbanOk(digits)) {
    throw new IbanError("invalid_hu_account", "A magyar számlaszám ellenőrző számjegye hibás.");
  }
  const bban = digits.length === 16 ? `${digits}00000000` : digits;
  // check digits: 98 - ((bban + "HU00") mod 97); H=17, U=30 -> "1730" + "00"
  const check = 98 - mod97(`${bban}173000`);
  return `HU${String(check).padStart(2, "0")}${bban}`;
}

/** Accepts either an IBAN (validated) or a HU account number (converted). Returns a normalised IBAN. */
export function toIbanFromAnyAccount(raw: string): string {
  const compact = normalizeIban(raw);
  if (/^[A-Z]{2}/.test(compact)) {
    if (!isValidIban(compact)) throw new IbanError("invalid_iban", "Érvénytelen IBAN.");
    return compact;
  }
  return huAccountToIban(raw);
}
