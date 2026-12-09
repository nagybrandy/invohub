// lib/company/backfill-server.ts
// The real store + NAV query behind runDirectoryBackfill (backfill.ts), used by
// the cron route. Reads only the public törzsszám of partners (never a name,
// address or account id) and writes only to the shared directory tables.
import { and, eq, isNotNull, isNull, lt, ne, or, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  client,
  companyDirectory as directoryTable,
  companyDirectoryBackfillCheck as checkTable,
  companyDirectoryExclusion as exclusionTable,
} from "@/db/schema";
import type { BackfillDeps } from "@/lib/company/backfill";
import { companyDirectory } from "@/lib/company/directory";
import { DIRECTORY_TTL_MS } from "@/lib/company/directory-freshness";
import { getNavClient } from "@/lib/nav/client";
import type { NavRealCredentials } from "@/lib/nav/resolve-credentials";

const digits = sql`regexp_replace(${client.taxNumber}, '[^0-9]', '', 'g')`;
const base = sql<string>`left(${digits}, 8)`;

export async function backfillCandidates(limit: number, now: Date = new Date()): Promise<string[]> {
  const staleBefore = new Date(now.getTime() - DIRECTORY_TTL_MS);
  const rows = await db
    .selectDistinct({ base })
    .from(client)
    .leftJoin(directoryTable, eq(directoryTable.taxNumberBase, base))
    .leftJoin(checkTable, eq(checkTable.taxNumberBase, base))
    .leftJoin(exclusionTable, eq(exclusionTable.taxNumberBase, base))
    .where(
      and(
        isNotNull(client.taxNumber),
        // A Hungarian adószám: the 8-digit törzsszám or the full 8-1-2 form.
        sql`${digits} ~ '^[0-9]{8}([0-9]{3})?$'`,
        or(isNull(client.partyType), ne(client.partyType, "private_person")),
        or(isNull(client.country), eq(client.country, "HU")),
        // Missing or stale in the directory, and not a known non-organisation.
        or(isNull(directoryTable.taxNumberBase), lt(directoryTable.fetchedAt, staleBefore)),
        or(isNull(directoryTable.incorporation), eq(directoryTable.incorporation, "ORGANIZATION")),
        or(isNull(checkTable.taxNumberBase), lt(checkTable.checkedAt, staleBefore)),
        // C3 opt-out: never ask NAV about an excluded törzsszám again.
        isNull(exclusionTable.taxNumberBase)
      )
    )
    .limit(limit);
  return rows.map((row) => row.base);
}

export function createBackfillDeps(credentials: NavRealCredentials, cap: number): BackfillDeps {
  const nav = getNavClient(credentials.environment);
  return {
    environment: credentials.environment,
    cap,
    candidates: (limit) => backfillCandidates(limit),
    query: (taxNumberBase) => nav.queryTaxpayer(credentials, taxNumberBase),
    save: (taxNumberBase, row) => companyDirectory.save(taxNumberBase, row),
    async markChecked(taxNumberBase, outcome) {
      const checkedAt = new Date();
      await db
        .insert(checkTable)
        .values({ taxNumberBase, outcome, checkedAt })
        .onConflictDoUpdate({ target: checkTable.taxNumberBase, set: { outcome, checkedAt } });
    },
  };
}
