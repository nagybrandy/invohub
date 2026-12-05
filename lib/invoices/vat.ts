// lib/invoices/vat.ts
// NAV VAT category metadata: rate resolution, exemption/reverse-charge reasons.
import type { VatCategory, VatRate } from "@/lib/invoices/types";

export const VAT_RATES: VatRate[] = [0, 5, 18, 27];

export const VAT_CATEGORIES: VatCategory[] = [
  "normal",
  "AAM",
  "TAM",
  "KBAET",
  "KBAUK",
  "FAD",
  "EUFAD37",
  "ATK",
];

/**
 * Categories that may still exist on stored invoices/drafts but are no longer
 * offered. AHK was never a valid NAV `vatExemption` case (it is only a
 * ProductCodeCategoryType), so it is kept readable (migration-free) but cannot
 * be submitted — see `navVatTreatmentFor`.
 */
export const LEGACY_VAT_CATEGORIES: VatCategory[] = ["AHK"];

export function isLegacyVatCategory(category: VatCategory): boolean {
  return LEGACY_VAT_CATEGORIES.includes(category);
}

export type NavVatTreatment =
  | { kind: "exemption"; case: "AAM" | "TAM" | "KBAET" | "KBAUK" }
  | { kind: "outOfScope"; case: "ATK" | "EUFAD37" }
  | { kind: "domesticReverseCharge" }
  | { kind: "unsupported" }
  | { kind: "none" };

/**
 * NAV OSA 3.0 element + case for a category. Allowed vatExemption cases: AAM,
 * TAM, KBAET, KBAUK, EAM, NAM, UNKNOWN; vatOutOfScope: ATK, EUFAD37, EUFADE,
 * EUE, HO, UNKNOWN. `vatDomesticReverseCharge` is only for Áfa tv. 142. §.
 */
export function navVatTreatmentFor(category: VatCategory): NavVatTreatment {
  switch (category) {
    case "normal":
      return { kind: "none" };
    case "AAM":
    case "TAM":
    case "KBAET":
    case "KBAUK":
      return { kind: "exemption", case: category };
    case "ATK":
    case "EUFAD37":
      return { kind: "outOfScope", case: category };
    case "FAD":
      return { kind: "domesticReverseCharge" };
    default:
      // TODO(needs-human-review): legacy AHK ("jövedéki termék") has no
      // unambiguous NAV equivalent (KBAET? EUE?). Refuse rather than guess.
      return { kind: "unsupported" };
  }
}

/**
 * The two categories almost every EV needs — shown directly in
 * `VatCategoryPicker`. The remaining five sit behind a "Speciális adózás"
 * expander (docs/design/app-ux-spec-2026-09-14.md §2.4, INV-7). Grouping
 * only — the categories themselves and their tax meaning are unchanged.
 */
export const COMMON_VAT_CATEGORIES: VatCategory[] = ["normal", "AAM"];

/** The five special-taxation categories hidden behind the "Speciális adózás" expander. */
export const ADVANCED_VAT_CATEGORIES: VatCategory[] = VAT_CATEGORIES.filter(
  (category) => !COMMON_VAT_CATEGORIES.includes(category)
);

/** Every category but "normal" always carries 0% VAT — the rate field is only meaningful for "normal". */
export function isExemptVatCategory(category: VatCategory): boolean {
  return category !== "normal";
}

/** The VAT rate that actually applies: exempt/reverse-charge categories are forced to 0%. */
export function resolveVatRate(category: VatCategory, rate: VatRate): VatRate {
  return isExemptVatCategory(category) ? 0 : rate;
}

const DEFAULT_REASON_HU: Record<Exclude<VatCategory, "normal">, string> = {
  AAM: "Alanyi adómentes",
  TAM: "Tárgyi adómentes",
  KBAET: "Adómentes Közösségen belüli termékértékesítés – új közlekedési eszköz nélkül",
  KBAUK: "Adómentes Közösségen belüli termékértékesítés – új közlekedési eszköz",
  AHK: "Adómentes Közösségen belüli termékértékesítés – jövedéki termék",
  FAD: "Fordított adózás",
  EUFAD37: "Fordított adózás",
  ATK: "Áfa tárgyi hatályán kívüli",
};

/** The stock NAV-style reason text for a category, or undefined for "normal" (taxed) lines. */
export function defaultVatExemptionReason(category: VatCategory): string | undefined {
  if (category === "normal") return undefined;
  return DEFAULT_REASON_HU[category];
}

/** Reason to print on the PDF/preview: an explicit override wins, else the category default. */
export function resolveVatExemptionReason(
  category: VatCategory,
  explicitReason?: string
): string | undefined {
  const trimmed = explicitReason?.trim();
  if (trimmed) return trimmed;
  return defaultVatExemptionReason(category);
}

/** Short label printed in the VAT column instead of a percentage for non-"normal" categories. */
export function vatCategoryShortLabel(category: VatCategory): string {
  return category;
}
