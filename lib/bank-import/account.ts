// lib/bank-import/account.ts
// Normalizes counterparty account identifiers: IBAN (upper-case, no spaces)
// or Hungarian BBAN (digits only, dashes/spaces removed).

export function normalizeAccount(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const compact = raw.replace(/[\s-]/g, "").toUpperCase();
  return compact || null;
}
