// lib/partners/query.ts
// Query hygiene for the partner search (spec 2026-12-05 §4.3.7): the server
// never answers an empty or short query with data, and LIKE wildcards typed by
// a caller must not turn a search into a listing.

export const MIN_QUERY_CHARS = 3;
export const MAX_QUERY_CHARS = 64;

/** Whitespace collapsed, `%` `_` `\` stripped, trimmed, truncated. */
export function normalizePartnerQuery(raw: string): string {
  return raw
    .replace(/[%_\\]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_QUERY_CHARS);
}

/** Digits/dashes only: matched as a complete adószám, never as a name or a prefix. */
export function isNumericQuery(query: string): boolean {
  return /^[\d\s-]+$/.test(query);
}

/** 8 digits (törzsszám), or the full 8-1-2 adószám, with or without dashes. */
export function looksLikeTaxNumber(query: string): boolean {
  return /^\d{8}(-?\d(-?\d{2})?)?$/.test(query.trim());
}
