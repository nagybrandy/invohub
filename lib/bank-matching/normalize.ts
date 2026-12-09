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

/** Optimal-string-alignment distance: edits incl. one swap of neighbours. */
function osaDistance(a: string, b: string): number {
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) =>
    Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0))
  );
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    }
  }
  return d[a.length][b.length];
}

const stripZeros = (s: string) => s.replace(/^0+/, "");

/**
 * Digit groups of a remittance that could be an invoice number tail. Removes
 * what commonly looks like one but is not: account numbers / IBANs, amounts
 * with thousands separators ("147 000", "147.000"), years, all-zero groups
 * and groups shorter than 3 digits.
 */
function candidateDigitGroups(remittance: string): string[] {
  const cleaned = stripDiacritics(remittance)
    .replace(/HU\d{2}(?:[ -]?\d{4}){6}/gi, " ")
    .replace(/\d{8}-\d{8}(?:-\d{8})?/g, " ")
    .replace(/\d{1,3}(?:[ .]\d{3})+(?![\d])/g, " ");
  return (cleaned.match(/\d+/g) ?? []).filter(
    (g) => g.length >= 3 && !/^0+$/.test(g) && !/^(19|20)\d\d$/.test(g)
  );
}

function tailSimilar(g: string, tail: string): boolean {
  // Padded form: only when the group keeps the padding (or the tail has none),
  // so "1147" is not a typo of "0147".
  const padded = tail.startsWith("0") ? g.startsWith("0") : true;
  if (padded && Math.abs(g.length - tail.length) <= 1 && osaDistance(g, tail) <= 1) return true;
  // Significant digits: the bare tail ("147" for 0147), or a same-length typo.
  const a = stripZeros(g);
  const b = stripZeros(tail);
  if (b.length < 3) return false;
  return a === b || (a.length === b.length && osaDistance(a, b) <= 1);
}

/**
 * True when the remittance holds a near-miss of the invoice number: its
 * numeric tail with one typo (a wrong, missing or extra digit, or two
 * neighbours swapped), or the tail on its own ("0147", "147"). False when the
 * exact number is present - that is `remittanceContainsInvoiceNumber`.
 *
 * Evidence for the REVIEW queue only: the scorer never makes it "exact" and
 * the auto-confirm gate never reads it. Per pair only - use
 * `uniqueSimilarInvoiceIds` when there are several open invoices.
 */
export function remittanceHasSimilarInvoiceNumber(remittance: string, invoiceNumber: string): boolean {
  if (!remittance || remittanceContainsInvoiceNumber(remittance, invoiceNumber)) return false;
  const tail = /(\d+)\D*$/.exec(invoiceNumber)?.[1];
  if (!tail) return false;
  // Short tails ("14") only count with their padding kept ("0041" for 0014).
  if (stripZeros(tail).length < 3 && tail.length < 4) return false;
  return candidateDigitGroups(remittance).some((g) => tailSimilar(g, tail));
}

/**
 * Set-level: the ids of open invoices whose number is a near miss in the
 * remittance, but only when that is unambiguous - nothing is cited exactly
 * and exactly one invoice is similar. Otherwise an empty set.
 */
export function uniqueSimilarInvoiceIds(
  remittance: string,
  invoices: readonly { id: string; invoiceNumber: string }[]
): Set<string> {
  if (!remittance) return new Set();
  if (invoices.some((i) => remittanceContainsInvoiceNumber(remittance, i.invoiceNumber))) return new Set();
  const hits = invoices.filter((i) => remittanceHasSimilarInvoiceNumber(remittance, i.invoiceNumber));
  return hits.length === 1 ? new Set([hits[0].id]) : new Set();
}
