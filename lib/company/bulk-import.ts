// lib/company/bulk-import.ts
// C2: nightly import of a company-data provider's changes into the shared
// company_directory. Companies only; dissolved / deleted companies leave the
// directory; a törzsszám on the opt-out list (C3) is never written. DB-free:
// the store is injected (bulk-import-server.ts).
import type { CompanyDataProvider, ProviderCompany } from "@/lib/company/providers/types";

export type DirectoryUpsertRow = {
  taxNumberBase: string;
  taxNumber: string;
  name: string;
  zipCode: string | null;
  city: string | null;
  address: string | null;
  country: string;
  incorporation: "ORGANIZATION";
};

export type BulkImportStore = {
  upsertOrganisations(rows: DirectoryUpsertRow[]): Promise<void>;
  removeOrganisations(taxNumberBases: string[]): Promise<void>;
};

export type BulkImportResult = {
  pages: number;
  upserted: number;
  removed: number;
  skipped: number;
  /** Set when maxPages cut the run short: pass it back to resume. */
  nextCursor?: string;
};

const DEFAULT_MAX_PAGES = 50;

/** "12345678-2-41" / "12345678241" / "12345678" → törzsszám + display form; null when not an adószám. */
function parseTaxNumber(raw: string): { base: string; full: string } | null {
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 8) return { base: digits, full: digits };
  if (digits.length === 11) return { base: digits.slice(0, 8), full: `${digits.slice(0, 8)}-${digits[8]}-${digits.slice(9)}` };
  return null;
}

function toRow(company: ProviderCompany, base: string, full: string): DirectoryUpsertRow | null {
  const name = company.name.trim();
  if (!name) return null;
  return {
    taxNumberBase: base,
    taxNumber: full,
    name,
    zipCode: company.zipCode?.trim() || null,
    city: company.city?.trim() || null,
    address: company.address?.trim() || null,
    country: company.country?.trim() || "HU",
    incorporation: "ORGANIZATION",
  };
}

export async function runCompanyBulkImport(args: {
  provider: CompanyDataProvider;
  store: BulkImportStore;
  since: Date | null;
  cursor?: string;
  maxPages?: number;
  /** C3 opt-out list: returns the subset of bases that must not be written. */
  isExcluded?: (bases: string[]) => Promise<Set<string>>;
}): Promise<BulkImportResult> {
  const maxPages = args.maxPages ?? DEFAULT_MAX_PAGES;
  const result: BulkImportResult = { pages: 0, upserted: 0, removed: 0, skipped: 0 };
  let cursor = args.cursor;

  do {
    if (result.pages >= maxPages) {
      result.nextCursor = cursor;
      break;
    }
    const page = await args.provider.fetchChanges({ since: args.since, cursor });
    result.pages++;

    const parsed = page.companies.map((c) => ({ company: c, tax: c.legalForm === "company" ? parseTaxNumber(c.taxNumber) : null }));
    const excluded = args.isExcluded
      ? await args.isExcluded(parsed.flatMap((p) => (p.tax ? [p.tax.base] : [])))
      : new Set<string>();

    // Keyed by törzsszám: one page may list a company twice (last entry wins),
    // and Postgres refuses to upsert the same key twice in one statement.
    const upsertByBase = new Map<string, DirectoryUpsertRow>();
    const removalSet = new Set<string>();
    for (const { company, tax } of parsed) {
      if (!tax || excluded.has(tax.base)) {
        result.skipped++;
        continue;
      }
      if (company.status !== "active") {
        upsertByBase.delete(tax.base);
        removalSet.add(tax.base);
        continue;
      }
      const row = toRow(company, tax.base, tax.full);
      if (!row) {
        result.skipped++;
        continue;
      }
      removalSet.delete(tax.base);
      upsertByBase.set(tax.base, row);
    }
    const upserts = [...upsertByBase.values()];
    const removals = [...removalSet];
    if (upserts.length) await args.store.upsertOrganisations(upserts);
    if (removals.length) await args.store.removeOrganisations(removals);
    result.upserted += upserts.length;
    result.removed += removals.length;
    cursor = page.nextCursor;
  } while (cursor);

  return result;
}
