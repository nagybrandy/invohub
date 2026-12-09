// lib/legal/provider.ts
// The one place for the service provider's company details. They appear in the
// imprint, the ÁSZF (section 1) and the privacy notice (controller). Every value
// comes from the owner; nothing here may be guessed or looked up and filled in
// without the owner's confirmation. While a required value is null the legal
// pages show a "[KITÖLTENDŐ]" placeholder and the draft badge.

export type ProviderDetails = {
  /** Full registered company name, e.g. "… Korlátolt Felelősségű Társaság". */
  companyName: string | null;
  /** Short name used in the running text, e.g. "… Kft.". */
  shortName: string | null;
  registeredOffice: string | null;
  /** Only when it differs from the registered office. */
  postalAddress: string | null;
  companyRegistrationNumber: string | null;
  registryCourt: string | null;
  taxNumber: string | null;
  /** Optional: only if the company has one. */
  euVatNumber: string | null;
  representative: string | null;
  email: string | null;
  /** Optional. */
  phone: string | null;
  privacyEmail: string | null;
  complaintResponseDays: number | null;
  /** "none" = no DPO is designated; otherwise the DPO's name and contact. */
  dpo: "none" | string | null;
  /** Hungarian date the documents take effect, e.g. "2027. január 1.". */
  effectiveDate: string | null;
};

// 2026-12-08: the owner said to use DigitalConto Kft.'s details for now.
// Sources (public company data, checked 2026-12-08): company name, tax number,
// company registration number, registered office and managing director from
// the company-information listings ceginfo.hu, companywall.hu, ceginformacio.hu
// and opten.hu (all agree on 32556074-2-13 / 13-09-233994); e-mail from
// DigitalConto's own FAQ (lib/assistant/knowledge/digitalconto-faq.json).
// Registry court follows from the "13" county code (Pest megye). Must be
// re-checked against an e-cegjegyzek.hu extract before publication.
export const PROVIDER: ProviderDetails = {
  companyName: "DigitalConto Korlátolt Felelősségű Társaság",
  shortName: "DigitalConto Kft.",
  registeredOffice: "2330 Dunaharaszti, Kengyel utca 5. 3. ajtó",
  postalAddress: null,
  companyRegistrationNumber: "13-09-233994",
  registryCourt: "Budapest Környéki Törvényszék Cégbírósága",
  taxNumber: "32556074-2-13",
  euVatNumber: null,
  representative: "Sárvári Gyöngyi ügyvezető",
  email: "info@digitalconto.hu",
  phone: null,
  privacyEmail: "info@digitalconto.hu",
  complaintResponseDays: 15,
  dpo: "none",
  // Owner sign-off 2026-12-09 (decision card in the project thread).
  effectiveDate: "2026. december 9.",
};

/** Hosting provider named in the imprint (Ekertv. 4. § f)). Public company data. */
export const HOSTING_PROVIDER = {
  name: "Vercel Inc.",
  address: "440 N Barranca Ave #4133, Covina, CA 91723, Amerikai Egyesült Államok",
  email: "privacy@vercel.com",
  web: "https://vercel.com",
} as const;

const OPTIONAL: ReadonlySet<keyof ProviderDetails> = new Set([
  "postalAddress",
  "euVatNumber",
  "phone",
]);

export function missingProviderFields(details: ProviderDetails = PROVIDER): (keyof ProviderDetails)[] {
  return (Object.keys(details) as (keyof ProviderDetails)[]).filter(
    (key) => !OPTIONAL.has(key) && (details[key] === null || details[key] === ""),
  );
}

export const PLACEHOLDER = "[KITÖLTENDŐ]";

export function providerValue(value: string | number | null): string {
  return value === null || value === "" ? PLACEHOLDER : String(value);
}
