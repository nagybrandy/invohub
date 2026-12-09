// lib/company/bulk-import-server.ts
// The real company_directory store behind runCompanyBulkImport (bulk-import.ts).
import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { companyDirectory } from "@/db/schema";
import type { BulkImportStore } from "@/lib/company/bulk-import";

const CHUNK = 500;

export const bulkImportStore: BulkImportStore = {
  async upsertOrganisations(rows) {
    for (let i = 0; i < rows.length; i += CHUNK) {
      const fetchedAt = new Date();
      await db
        .insert(companyDirectory)
        .values(rows.slice(i, i + CHUNK).map((row) => ({ ...row, fetchedAt })))
        .onConflictDoUpdate({
          target: companyDirectory.taxNumberBase,
          set: {
            taxNumber: sql`excluded.tax_number`,
            name: sql`excluded.name`,
            zipCode: sql`excluded.zip_code`,
            city: sql`excluded.city`,
            address: sql`excluded.address`,
            country: sql`excluded.country`,
            incorporation: sql`excluded.incorporation`,
            fetchedAt: sql`excluded.fetched_at`,
          },
        });
    }
  },

  async removeOrganisations(bases) {
    for (let i = 0; i < bases.length; i += CHUNK) {
      // Only organisation rows: a sole proprietor someone looked up by adószám stays.
      await db
        .delete(companyDirectory)
        .where(
          and(inArray(companyDirectory.taxNumberBase, bases.slice(i, i + CHUNK)), eq(companyDirectory.incorporation, "ORGANIZATION"))
        );
    }
  },
};
