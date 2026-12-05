// lib/bank-matching/normalize.ts
// Normalize party names and remittance text for deterministic matching.

const COMPANY_SUFFIXES =
  /\b(kft|zrt|bt|nyrt|ev|e\.?\s*v\.?|kkt|ltd|llc|inc|gmbh|srl)\b/gi;

export function stripDiacritics(value: string): string {
  return value.normalize("NFD").replace(/\p{M}/gu, "");
}

/** Lowercase, strip accents/punctuation/company suffixes for comparison. */
export function normalizePartyName(name: string): string {
  return stripDiacritics(name)
    .toLowerCase()
    .replace(COMPANY_SUFFIXES, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

/** Spaced tokens for display/search; use `compactRemittance` for invoice refs. */
export function normalizeRemittance(text: string): string {
  return stripDiacritics(text)
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

/** Remittance with separators removed so invoice numbers match mid-string. */
export function compactRemittance(text: string): string {
  return stripDiacritics(text)
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
}

export function normalizeInvoiceNumber(invoiceNumber: string): string {
  return stripDiacritics(invoiceNumber)
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
}

/**
 * True when the invoice number appears in the remittance as its own token.
 * Separators are ignored for matching (INV-2026-0014 == inv 2026/0014), but
 * the hit must not touch a digit on either side — INV-2026-0014 is not found
 * in INV-2026-00147 or INV-2026-0014-1. Whitespace counts as a hard boundary,
 * so two numbers listed one after another are both found.
 */
export function remittanceContainsInvoiceNumber(remittance: string, invoiceNumber: string): boolean {
  const needle = normalizeInvoiceNumber(invoiceNumber);
  if (!needle) return false;
  const plain = stripDiacritics(remittance).toUpperCase();
  let hay = "";
  const gapBefore: boolean[] = []; // whitespace seen between previous alnum and this one
  let sawSpace = false;
  for (const ch of plain) {
    if (/[A-Z0-9]/.test(ch)) {
      hay += ch;
      gapBefore.push(sawSpace);
      sawSpace = false;
    } else if (/\s/.test(ch)) {
      sawSpace = true;
    }
  }
  let from = 0;
  for (;;) {
    const at = hay.indexOf(needle, from);
    if (at < 0) return false;
    const end = at + needle.length;
    const beforeOk = at === 0 || gapBefore[at] || !/[0-9]/.test(hay[at - 1]);
    const afterOk = end >= hay.length || gapBefore[end] || !/[0-9]/.test(hay[end]);
    if (beforeOk && afterOk) return true;
    from = at + 1;
  }
}
