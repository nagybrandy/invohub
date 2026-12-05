// lib/invoices/oss-rates.ts
// EU member-state VAT rates for OSS (one-stop-shop) B2C distance sales, plus
// pure eligibility / threshold helpers.
//
// TODO(needs-human-review): TAX-GATED. Every figure comes from the research
// doc docs/research/2026-12-05-oss-vat-rates.md (EC "Your Europe" table, page
// last checked 13/07/2026, read 2026-12-05) and is `verified: false` until a
// Hungarian tax professional / TEDB confirms it for the invoice date. Rates
// are looked up, never computed. No 2027 data exists; re-check late Dec 2026.
// Regional rates (Azores, Madeira, Greek islands) are excluded. EL's 17 is
// listed by the EC; excluded as an island-only rate (see the EL entry).
// CZ/DK zero rates are not Art. 98 reduced rates and are omitted from `reduced`.

export type OssRate = {
  country: string; // ISO-style code as used by the EC table (EL = Greece)
  name: string;
  standard: number;
  reduced: number[];
  superReduced?: number;
  parking?: number;
  sourceUrl: string;
  /** Date the source was read. */
  checkedOn: string;
  /** TODO(needs-human-review): the source is "as of July 2026"; effective date is the research-pinned 2026-12-01. */
  effectiveFrom: string;
  verified: false;
};

const SOURCE_URL = "https://europa.eu/youreurope/business/taxation/vat/vat-rules-rates/index_en.htm";

const row = (
  country: string,
  name: string,
  standard: number,
  reduced: number[],
  extra: { superReduced?: number; parking?: number } = {}
): OssRate => ({
  country,
  name,
  standard,
  reduced,
  ...extra,
  sourceUrl: SOURCE_URL,
  checkedOn: "2026-12-05",
  effectiveFrom: "2026-12-01",
  verified: false,
});

export const OSS_RATES: readonly OssRate[] = [
  row("AT", "Austria", 20, [10, 13], { parking: 13 }),
  row("BE", "Belgium", 21, [6, 12], { parking: 12 }),
  row("BG", "Bulgaria", 20, [9]),
  row("CY", "Cyprus", 19, [5, 9], { superReduced: 3 }),
  row("CZ", "Czechia", 21, [12]),
  row("DE", "Germany", 19, [7]),
  row("DK", "Denmark", 25, []),
  row("EE", "Estonia", 24, [9]),
  // TODO(needs-human-review): the EC table also lists 17 for Greece; it is an island-only rate (regional, excluded). Source: EC Your Europe table, see SOURCE_URL.
  row("EL", "Greece", 24, [6, 13], { superReduced: 4 }),
  row("ES", "Spain", 21, [10], { superReduced: 4 }),
  row("FI", "Finland", 25.5, [10, 13.5]),
  row("FR", "France", 20, [5.5, 10], { superReduced: 2.1 }),
  row("HR", "Croatia", 25, [5, 13]),
  row("HU", "Hungary", 27, [5, 18]),
  row("IE", "Ireland", 23, [9, 13.5]),
  row("IT", "Italy", 22, [5, 10], { superReduced: 4 }),
  row("LT", "Lithuania", 21, [5, 12]),
  row("LU", "Luxembourg", 17, [8], { superReduced: 3, parking: 14 }),
  row("LV", "Latvia", 21, [5, 12]),
  row("MT", "Malta", 18, [5, 7], { parking: 12 }),
  row("NL", "Netherlands", 21, [9]),
  row("PL", "Poland", 23, [5, 8]),
  row("PT", "Portugal", 23, [6, 13], { parking: 13 }),
  row("RO", "Romania", 21, [11]),
  row("SE", "Sweden", 25, [6, 12]),
  row("SI", "Slovenia", 22, [5, 9.5]),
  row("SK", "Slovakia", 23, [5, 19]),
];

/** Directive 2006/112/EC Art. 59c(1); Áfa tv. 49/A. § (1) c). Net, all other EU states combined. */
export const OSS_DISTANCE_SALES_THRESHOLD_EUR = 10000;

export type OssEligibility = { eligible: true } | { eligible: false; reason: "aam" };

/**
 * OSS is not offered to an alanyi adómentes (AAM) user: the AAM exemption
 * covers only supplies in the member state of establishment (Art. 284), and
 * whether an AAM may use OSS is an open question.
 * TODO(needs-human-review): resolve with a tax professional before lifting.
 */
export function checkOssEligibility(input: { isAam: boolean }): OssEligibility {
  return input.isAam ? { eligible: false, reason: "aam" } : { eligible: true };
}

export type OssThresholdWarning = {
  exceededIn: Array<"current" | "previous">;
  /** The user must file a változásbejelentés with NAV to switch regime; never switched automatically. */
  requiresChangeNotification: true;
};

/** Warns when the EUR 10 000 limit is exceeded in the current OR the preceding calendar year. */
export function ossThresholdWarning(input: {
  currentYearNetEur: number;
  previousYearNetEur: number;
}): OssThresholdWarning | null {
  const exceededIn: Array<"current" | "previous"> = [];
  if (input.currentYearNetEur > OSS_DISTANCE_SALES_THRESHOLD_EUR) exceededIn.push("current");
  if (input.previousYearNetEur > OSS_DISTANCE_SALES_THRESHOLD_EUR) exceededIn.push("previous");
  return exceededIn.length > 0 ? { exceededIn, requiresChangeNotification: true } : null;
}
