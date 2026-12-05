// lib/assistant/knowledge/sections.ts
// Hand-written, reviewed metadata for the DigitalConto FAQ sections and entries.
// Kept free of path aliases and runtime-only syntax so scripts/refresh-faq-knowledge.mjs
// can import it directly.
//
// tax: true  -> an answer drawn from this section carries the "not tax advice" disclaimer.
// scope: "digitalconto-service" -> about DigitalConto's own fees, contract or routine; never
// shown to InvoHub users (owner decision 2026-12-05): the entries are marked excluded.

export type SectionMeta = { tax: boolean; scope: "general" | "digitalconto-service" };

export const SECTION_META: Record<string, SectionMeta> = {
  "working-with-us": { tax: false, scope: "digitalconto-service" },
  "registering-as-ev": { tax: true, scope: "general" },
  "ugyfelkapu-onya": { tax: false, scope: "general" },
  "choosing-a-tax-scheme": { tax: true, scope: "general" },
  invoicing: { tax: true, scope: "general" },
  "vat-codes": { tax: true, scope: "general" },
  "platform-income": { tax: true, scope: "general" },
  "vat-exemption": { tax: true, scope: "general" },
  "taxes-and-deadlines": { tax: true, scope: "general" },
  "hipa-mkik": { tax: true, scope: "general" },
  banking: { tax: false, scope: "general" },
  "health-insurance": { tax: true, scope: "general" },
  immigration: { tax: true, scope: "general" },
  "monthly-routine": { tax: false, scope: "digitalconto-service" },
  payroll: { tax: true, scope: "general" },
  "kft-matters": { tax: true, scope: "general" },
  "pausing-closing": { tax: true, scope: "general" },
  "our-fees": { tax: false, scope: "digitalconto-service" },
  "when-something-goes-wrong": { tax: true, scope: "general" },
  "what-we-do-not-do": { tax: false, scope: "digitalconto-service" },
  "key-figures": { tax: true, scope: "general" },
  "tax-year": { tax: true, scope: "general" },
};

/** Individual entries left out although their section is general: they describe Számlázz.hu's own screens or codes. */
export const EXCLUDED_ENTRY_IDS: Record<string, string> = {
  "faq-invoicing--how-to-invoice": "Számlázz.hu-specific instructions",
  "faq-invoicing--invite-accountant": "Számlázz.hu-specific instructions",
  "faq-invoicing--receipt-notification": "Számlázz.hu-specific notification",
  "faq-vat-codes--client-eu-vat-number": "Számlázz.hu-specific VAT code names",
  "faq-vat-codes--client-outside-eu": "Számlázz.hu-specific VAT code names",
  "faq-platform-income--upwork": "Számlázz.hu-specific VAT code names; the entry says DigitalConto's position is still being standardised",
};

// Entries inside general sections that still describe what DigitalConto itself does or charges.
const OWN_SERVICE_IDS = [
  "registering-as-ev--registration-service",
  "registering-as-ev--registration-requirements",
  "registering-as-ev--already-registered",
  "banking--bank-statements",
  "banking--bank-access",
  "banking--which-bank",
  "taxes-and-deadlines--monthly-amount-in-advance",
  "immigration--residence-permit-handling",
  "payroll--payroll-cost",
  "payroll--payroll-monthly-output",
  "kft-matters--kft-setup",
  "kft-matters--foreign-reporting",
  "pausing-closing--suspension-notice",
  "pausing-closing--switch-accountant",
  "pausing-closing--leaving-us",
];
for (const slug of OWN_SERVICE_IDS) EXCLUDED_ENTRY_IDS[`faq-${slug}`] = "DigitalConto's own fees, services or processes";

// Entries that quote DigitalConto's own prices (reviewer finding, 2026-12-05).
for (const id of [
  "faq-kft-matters--kft-on-hold",
  "faq-when-something-goes-wrong--nav-audit",
  "faq-when-something-goes-wrong--nav-response-time",
  "faq-when-something-goes-wrong--missed-filings",
  "faq-kft-matters--year-end",
  "faq-pausing-closing--suspension", // states DigitalConto accounting fees
]) EXCLUDED_ENTRY_IDS[id] = "DigitalConto fee";

/** Null when the entry may be used, otherwise the reason it is excluded. */
export function exclusionReason(entry: { id: string; section: { id: string } }): string | null {
  const meta = SECTION_META[entry.section.id];
  if (meta?.scope === "digitalconto-service") return "DigitalConto's own fees, services or processes";
  return EXCLUDED_ENTRY_IDS[entry.id] ?? null;
}
