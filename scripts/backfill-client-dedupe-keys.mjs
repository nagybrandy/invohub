#!/usr/bin/env node
// scripts/backfill-client-dedupe-keys.mjs
// Owner-only, one-off, run AFTER the 0016 migration is applied: fills
// client.dedupe_key for rows that predate partner auto-save, using the same
// lib/clients/dedupe.ts the app uses. Idempotent (only rows with a NULL key
// are touched; compare-and-set on NULL). Does NOT merge duplicate partners.
//
// Dry run by default (prints counts only). Pass --apply to write.
//
// Usage (needs DATABASE_URL in the environment or a local .env):
//   node scripts/backfill-client-dedupe-keys.mjs            # dry run
//   node scripts/backfill-client-dedupe-keys.mjs --apply    # write
import { register } from "node:module";
import { config } from "dotenv";

config({ path: ".env" });
register("./lib/alias-loader.mjs", import.meta.url);

const apply = process.argv.includes("--apply");

async function main() {
  if (!process.env.DATABASE_URL) {
    console.error("DATABASE_URL is not set.");
    process.exit(1);
  }

  const { partnerDedupeKey } = await import("@/lib/clients/dedupe");
  const { neon } = await import("@neondatabase/serverless");
  const sql = neon(process.env.DATABASE_URL);

  const rows = await sql`
    SELECT id, name, tax_number AS "taxNumber", eu_vat_number AS "euVatNumber",
           zip_code AS "zipCode", city, address, country
      FROM client
     WHERE dedupe_key IS NULL`;

  let keyable = 0;
  let unkeyable = 0;
  let written = 0;
  for (const row of rows) {
    const key = partnerDedupeKey(row);
    if (!key) {
      unkeyable += 1; // empty name
      continue;
    }
    keyable += 1;
    if (!apply) continue;
    const result = await sql`UPDATE client SET dedupe_key = ${key} WHERE id = ${row.id} AND dedupe_key IS NULL RETURNING id`;
    if (result.length === 1) written += 1;
  }

  console.log(`Clients without a dedupe key: ${rows.length}`);
  console.log(`  keyable:   ${keyable}`);
  console.log(`  no name:   ${unkeyable}`);
  if (!apply) {
    console.log("\nDry run — nothing written. Re-run with --apply to write.");
    return;
  }
  console.log(`Written: ${written}`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
