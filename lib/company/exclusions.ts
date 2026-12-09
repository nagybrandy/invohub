// lib/company/exclusions.ts
// C3 opt-out / removal path for the shared company directory (plan
// docs/plans/2026-12-04-webshop-plugins-and-company-import.md §2.3/5). An
// excluded törzsszám is deleted from company_directory at once and never
// written again: directory.save checks the list (that covers on-demand NAV
// lookups and the C1 sweep), and the C2 bulk import asks excludedBases().
// A NAV lookup by exact adószám still answers the person asking; it is just
// not cached or offered to anyone else.
import { desc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { companyDirectory, companyDirectoryExclusion } from "@/db/schema";

/** The 8-digit törzsszám of an adószám (8 or 11 digits); null for anything else. */
export function taxBaseOf(raw: string): string | null {
  const digits = raw.replace(/\D/g, "");
  return digits.length === 8 || digits.length === 11 ? digits.slice(0, 8) : null;
}

export async function excludeFromDirectory(taxNumber: string, createdBy?: string): Promise<string | null> {
  const base = taxBaseOf(taxNumber);
  if (!base) return null;
  await db
    .insert(companyDirectoryExclusion)
    .values({ taxNumberBase: base, createdBy: createdBy ?? null })
    .onConflictDoNothing();
  await db.delete(companyDirectory).where(eq(companyDirectory.taxNumberBase, base));
  return base;
}

export async function includeInDirectory(taxNumber: string): Promise<string | null> {
  const base = taxBaseOf(taxNumber);
  if (!base) return null;
  await db.delete(companyDirectoryExclusion).where(eq(companyDirectoryExclusion.taxNumberBase, base));
  return base;
}

export async function listExclusions() {
  return db.select().from(companyDirectoryExclusion).orderBy(desc(companyDirectoryExclusion.createdAt)).limit(1000);
}

/** The subset of `bases` on the opt-out list (one query). */
export async function excludedBases(bases: string[]): Promise<Set<string>> {
  if (bases.length === 0) return new Set();
  const rows = await db
    .select({ taxNumberBase: companyDirectoryExclusion.taxNumberBase })
    .from(companyDirectoryExclusion)
    .where(inArray(companyDirectoryExclusion.taxNumberBase, bases));
  return new Set(rows.map((row) => row.taxNumberBase));
}
