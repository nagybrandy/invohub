// lib/partners/sources.ts
// The real (database / NAV backed) sources injected into searchPartners by the
// route. Own partners are NOT searched here — the composer filters its loaded
// list client-side — the only `client` read is the account's OWN törzsszám set,
// to hide hits it already has. Nothing from another account is read in PR 2.
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { client } from "@/db/schema";
import type { Company } from "@/lib/companies/service";
import { searchDirectoryOrganisations } from "@/lib/company/directory";
import { lookupCompanyCached } from "@/lib/company/lookup-server";
import { searchRegistryByName } from "@/lib/partners/registry";
import type { PartnerSearchSources } from "@/lib/partners/search";

export function createPartnerSearchSources(company: Company | null): PartnerSearchSources {
  return {
    async ownTaxBases(userId) {
      const rows = await db.select({ taxNumber: client.taxNumber }).from(client).where(eq(client.userId, userId));
      const bases = new Set<string>();
      for (const row of rows) {
        const digits = (row.taxNumber ?? "").replace(/\D/g, "");
        if (digits.length >= 8) bases.add(digits.slice(0, 8));
      }
      return bases;
    },
    directoryByName: (query) => searchDirectoryOrganisations(query),
    registryByName: (query) => searchRegistryByName(query),
    nav: (taxNumber) => lookupCompanyCached(taxNumber, company),
  };
}
