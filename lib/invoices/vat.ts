// lib/invoices/vat.ts
// NAV VAT category metadata: rate resolution, exemption/reverse-charge reasons.
import type { VatCategory, VatRate } from "@/lib/invoices/types";

export const VAT_RATES: VatRate[] = [0, 5, 18, 27];

export const VAT_CATEGORIES: VatCategory[] = [
  "normal",
  "AAM",
  "TAM",
  "KBAET",
  "AHK",
  "FAD",
  "ATK",
];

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
  KBAET: "Adómentes Közösségen belüli termékértékesítés – új közlekedési eszköz",
  AHK: "Adómentes Közösségen belüli termékértékesítés – jövedéki termék",
  FAD: "Fordított adózás",
  ATK: "Áfa tárgyi hatályán kívüli",
};

/** The stock NAV-style reason text for a category, or undefined for "normal" (taxed) lines. */
export function defaultVatExemptionReason(category: VatCategory): string | undefined {
  if (category === "normal") return undefined;
  return DEFAULT_REASON_HU[category];
}

// Foreign-language legal mentions (docs/research/2026-12-05-invoice-texts-de-fr-es.md §3).
// Printed bilingually, Hungarian first ("Fordított adózás / <phrase>"), until a
// professional confirms a foreign-only mention satisfies Áfa tv. 169. §.
// TODO(needs-human-review): FAD phrases are verbatim from Directive 2006/112/EC
// Art. 226(11a) (es capitalised at line start); AAM / KBAET phrasing is
// composed (research §3.5, §3.6), not an official wording. TAM, AHK and ATK
// have no researched foreign text and stay Hungarian-only.
type ForeignLocale = "de" | "fr" | "es";
const FOREIGN_MENTIONS: Partial<Record<VatCategory, Record<ForeignLocale, string>>> = {
  FAD: {
    de: "Steuerschuldnerschaft des Leistungsempfängers",
    fr: "Autoliquidation",
    es: "Inversión del sujeto pasivo",
  },
  AAM: {
    de: "Steuerbefreit – Sonderregelung für Kleinunternehmen (Art. 284 Richtlinie 2006/112/EG)",
    fr: "Exonéré de TVA – régime particulier des petites entreprises (art. 284 de la directive 2006/112/CE)",
    es: "Exento de IVA – régimen especial de las pequeñas empresas (art. 284 de la Directiva 2006/112/CE)",
  },
  KBAET: {
    de: "Steuerfreie innergemeinschaftliche Lieferung (Art. 138 Richtlinie 2006/112/EG)",
    fr: "Livraison intracommunautaire exonérée (art. 138 de la directive 2006/112/CE)",
    es: "Entrega intracomunitaria exenta (art. 138 de la Directiva 2006/112/CE)",
  },
};

/**
 * Reason to print on the PDF/preview: an explicit override wins, else the
 * category default — bilingual (Hungarian first) for a de/fr/es document.
 */
export function resolveVatExemptionReason(
  category: VatCategory,
  explicitReason?: string,
  locale?: string
): string | undefined {
  const trimmed = explicitReason?.trim();
  if (trimmed) return trimmed;
  const base = defaultVatExemptionReason(category);
  if (!base || (locale !== "de" && locale !== "fr" && locale !== "es")) return base;
  const foreign = FOREIGN_MENTIONS[category]?.[locale];
  return foreign ? `${base} / ${foreign}` : base;
}

/** Short label printed in the VAT column instead of a percentage for non-"normal" categories. */
export function vatCategoryShortLabel(category: VatCategory): string {
  return category;
}
