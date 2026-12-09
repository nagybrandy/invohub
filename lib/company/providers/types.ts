// lib/company/providers/types.ts
// Provider-agnostic shape of a licensed Hungarian company-data feed (C2, plan
// docs/plans/2026-12-04-webshop-plugins-and-company-import.md §2.3/1). A real
// provider (Opten, Céginformáció.hu, CompanyWall, Bisnode/D&B…) is wired in
// C4, after the owner's contract; until then only the mock exists.

export type ProviderCompany = {
  /** Adószám as the provider sends it: 8 digits or 8-1-2, with or without dashes. */
  taxNumber: string;
  name: string;
  zipCode?: string;
  city?: string;
  address?: string;
  country?: string;
  /** Cégjegyzékszám, when the provider has it. Not stored yet. */
  registrationNumber?: string;
  /** "sole_proprietor" rows are never imported (EV data needs the lawyer's sign-off). */
  legalForm: "company" | "sole_proprietor";
  /** Anything but "active" removes the company from the directory. */
  status: "active" | "under_liquidation" | "dissolved" | "deleted";
  changedAt: Date;
};

export type ProviderPage = { companies: ProviderCompany[]; nextCursor?: string };

export type CompanyDataProvider = {
  id: string;
  /** Companies changed after `since` (null = the full data set), one page at a time. */
  fetchChanges(args: { since: Date | null; cursor?: string }): Promise<ProviderPage>;
};
