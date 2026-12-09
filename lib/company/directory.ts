// lib/company/directory.ts
// Shared cache of NAV queryTaxpayer answers (company_directory table). Public
// registry data keyed by the 8-digit törzsszám: once anyone looked an adószám
// up, the next lookup is a DB read instead of a NAV round trip.
import { and, eq, ilike, or } from "drizzle-orm";
import { db } from "@/db";
import { companyDirectory as companyDirectoryTable, companyDirectoryExclusion } from "@/db/schema";
import { type CompanyDirectory } from "@/lib/company/directory-freshness";
import { MIN_QUERY_CHARS, normalizePartnerQuery } from "@/lib/partners/query";
import type { DirectoryRow } from "@/lib/partners/search";

export { DIRECTORY_TTL_MS, isFresh, type DirectoryEntry } from "@/lib/company/directory-freshness";


export const companyDirectory: CompanyDirectory = {
  async get(taxNumberBase) {
    const [row] = await db
      .select()
      .from(companyDirectoryTable)
      .where(eq(companyDirectoryTable.taxNumberBase, taxNumberBase))
      .limit(1);
    if (!row) return null;
    return {
      fetchedAt: row.fetchedAt,
      result: {
        name: row.name,
        taxNumber: row.taxNumber,
        zipCode: row.zipCode ?? undefined,
        city: row.city ?? undefined,
        address: row.address ?? undefined,
        country: row.country,
        incorporation: row.incorporation ?? undefined,
      },
    };
  },

  async save(taxNumberBase, result) {
    if (!result.name.trim()) return;
    // C3 opt-out: an excluded törzsszám is never cached again.
    const [excluded] = await db
      .select({ taxNumberBase: companyDirectoryExclusion.taxNumberBase })
      .from(companyDirectoryExclusion)
      .where(eq(companyDirectoryExclusion.taxNumberBase, taxNumberBase))
      .limit(1);
    if (excluded) return;
    const values = {
      taxNumber: result.taxNumber,
      name: result.name,
      zipCode: result.zipCode ?? null,
      city: result.city ?? null,
      address: result.address ?? null,
      country: result.country || "HU",
      incorporation: result.incorporation ?? null,
      fetchedAt: new Date(),
    };
    await db
      .insert(companyDirectoryTable)
      .values({ taxNumberBase, ...values })
      .onConflictDoUpdate({ target: companyDirectoryTable.taxNumberBase, set: values });
  },
};

const NAME_SEARCH_FETCH = 25;

/**
 * Name search over the shared directory for the partner field. ORGANISATIONS
 * ONLY: NAV also answers for sole proprietors, so the directory can hold EVs
 * who never opted in; those (and rows of unknown type) are reachable only
 * through an exact adószám. Word-prefix match, never a substring; the caller
 * ranks and trims to 5. No offset, no total.
 */
export async function searchDirectoryOrganisations(rawQuery: string): Promise<DirectoryRow[]> {
  const query = normalizePartnerQuery(rawQuery);
  if (query.length < MIN_QUERY_CHARS) return [];
  const rows = await db
    .select()
    .from(companyDirectoryTable)
    .where(
      and(
        eq(companyDirectoryTable.incorporation, "ORGANIZATION"),
        or(ilike(companyDirectoryTable.name, `${query}%`), ilike(companyDirectoryTable.name, `% ${query}%`))
      )
    )
    .limit(NAME_SEARCH_FETCH);
  return rows.map((row) => ({
    taxNumberBase: row.taxNumberBase,
    taxNumber: row.taxNumber,
    name: row.name,
    zipCode: row.zipCode,
    city: row.city,
    address: row.address,
    country: row.country,
    incorporation: row.incorporation,
  }));
}
