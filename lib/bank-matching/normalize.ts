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
 * A number that is safe enough to drive an AUTOMATIC decision: at least 4
 * significant characters and at least one letter (a prefix such as INV-).
 * Digits-only or very short numbers ("7", "2026/14", "0014") collide with
 * amounts, dates and other references, so they only ever reach review.
 */
export function isStrongInvoiceNumber(invoiceNumber: string): boolean {
  const n = normalizeInvoiceNumber(invoiceNumber);
  return n.length >= 4 && /[A-Z]/.test(n);
}

/**
 * True when the invoice number appears in the remittance as its own token.
 * Separators are ignored for matching (INV-2026-0014 == inv 2026/0014), but
 * the hit must not touch a digit on either side - INV-2026-0014 is not found
 * in INV-2026-00147 or INV-2026-0014-1. Whitespace counts as a hard boundary,
 * so two numbers listed one after another are both found. Weak numbers (see
 * isStrongInvoiceNumber) need a real token boundary - a separator or the edge
 * of the text - on both sides.
 */
export function remittanceContainsInvoiceNumber(remittance: string, invoiceNumber: string): boolean {
  const needle = normalizeInvoiceNumber(invoiceNumber);
  if (!needle) return false;
  const strong = isStrongInvoiceNumber(invoiceNumber);
  const plain = stripDiacritics(remittance).toUpperCase();
  let hay = "";
  const gapBefore: boolean[] = []; // whitespace seen between previous alnum and this one
  const sepBefore: boolean[] = []; // any non-alphanumeric seen between previous alnum and this one
  let sawSpace = false;
  let sawSep = false;
  for (const ch of plain) {
    if (/[A-Z0-9]/.test(ch)) {
      hay += ch;
      gapBefore.push(sawSpace);
      sepBefore.push(sawSep);
      sawSpace = false;
      sawSep = false;
    } else {
      sawSep = true;
      if (/\s/.test(ch)) sawSpace = true;
    }
  }
  let from = 0;
  for (;;) {
    const at = hay.indexOf(needle, from);
    if (at < 0) return false;
    const end = at + needle.length;
    let beforeOk: boolean;
    let afterOk: boolean;
    if (strong) {
      beforeOk = at === 0 || gapBefore[at] || !/[0-9]/.test(hay[at - 1]);
      afterOk = end >= hay.length || gapBefore[end] || !/[0-9]/.test(hay[end]);
    } else {
      beforeOk = at === 0 || sepBefore[at];
      afterOk = end >= hay.length || sepBefore[end];
    }
    if (beforeOk && afterOk) return true;
    from = at + 1;
  }
}
