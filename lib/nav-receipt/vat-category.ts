// lib/nav-receipt/vat-category.ts
// Maps an InvoHub line-item VAT rate (+ the company's AAM/vatExempt flag) to
// the NAV eRECEIPT vat-category *name* string required in <vat> — NAV wants
// the published category name, not a rate code (see plan §1.2).
//
// Verified 2026-12-10 against the published spec (nav-gov-hu/eRECEIPT,
// NAV_Nyugta_adatszolgaltatas_IF_specifikacio_v1.3.pdf §5.9, the
// /vat-category/list sample response): exactly "0%", "5%", "18%", "27%",
// "Alanyi adómentes", "Egyéb", all valid from 2026-09-01. NAV's FAQ
// (nav.gov.hu, Nyugtaadat-szolgáltatás GYIK 10.) puts tárgyi adómentes
// sales under "Egyéb". Do not scatter these strings elsewhere — always go
// through toNavVatCategory().
export const NAV_VAT_CATEGORIES = {
  aam: "Alanyi adómentes",
  rate0: "0%",
  rate5: "5%",
  rate18: "18%",
  rate27: "27%",
  other: "Egyéb",
} as const;

export type NavVatCategory = (typeof NAV_VAT_CATEGORIES)[keyof typeof NAV_VAT_CATEGORIES];

const RATE_TO_CATEGORY: Record<number, NavVatCategory> = {
  0: NAV_VAT_CATEGORIES.rate0,
  5: NAV_VAT_CATEGORIES.rate5,
  18: NAV_VAT_CATEGORIES.rate18,
  27: NAV_VAT_CATEGORIES.rate27,
};

/**
 * OQ-2 (plan §8, unresolved): a 0%-VAT line from a *non*-AAM company maps to
 * the "0%" category here, not the catch-all — confirm with human sign-off.
 * A tárgyi adómentes (TAM) line goes to "Egyéb" (NAV GYIK 10.). An AAM
 * company reports everything as "Alanyi adómentes".
 */
export function toNavVatCategory(vatRate: number, opts?: { vatExempt?: boolean; tam?: boolean }): NavVatCategory {
  if (opts?.vatExempt) return NAV_VAT_CATEGORIES.aam;
  if (opts?.tam) return NAV_VAT_CATEGORIES.other;
  return RATE_TO_CATEGORY[vatRate] ?? NAV_VAT_CATEGORIES.other;
}
