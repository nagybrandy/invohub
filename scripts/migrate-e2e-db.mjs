#!/usr/bin/env node
// scripts/migrate-e2e-db.mjs
// Applies the drizzle migrations newer than the scratch DB's baseline to the
// CI E2E database (invohub-e2e), so signed-in E2E specs run against the
// current schema. Additive statements only: any DROP/RENAME/TRUNCATE/DELETE/
// column type change aborts. Reads ONLY E2E_DATABASE_URL (never
// DATABASE_URL), so a local .env pointing at production is never used.
// Applied tags are recorded in "_e2e_migration".
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { neon } from "@neondatabase/serverless";

const require = createRequire(import.meta.url);
const { pendingTags, splitStatements, destructiveStatement, isAlreadyAppliedError } = require("./lib/e2e-migrations.cjs");

const url = process.env.E2E_DATABASE_URL;
if (!url) {
  console.log("[migrate-e2e-db] E2E_DATABASE_URL not set; nothing to do.");
  process.exit(0);
}

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const journal = JSON.parse(readFileSync(path.join(root, "drizzle/meta/_journal.json"), "utf8"));
const sql = neon(url);

await sql.query('CREATE TABLE IF NOT EXISTS "_e2e_migration" ("tag" text PRIMARY KEY, "applied_at" timestamptz NOT NULL DEFAULT now())');
const applied = new Set((await sql.query('SELECT "tag" FROM "_e2e_migration"')).map((r) => r.tag));
const todo = pendingTags(journal, applied);

for (const tag of todo) {
  const statements = splitStatements(readFileSync(path.join(root, "drizzle", `${tag}.sql`), "utf8"));
  const bad = statements.find(destructiveStatement);
  if (bad) {
    console.error(`[migrate-e2e-db] ${tag} is not additive, refusing: ${bad.slice(0, 120)}`);
    process.exit(1);
  }
  for (const stmt of statements) {
    try {
      await sql.query(stmt);
    } catch (error) {
      if (!isAlreadyAppliedError(error)) throw error;
    }
  }
  await sql.query('INSERT INTO "_e2e_migration" ("tag") VALUES ($1) ON CONFLICT DO NOTHING', [tag]);
  console.log(`[migrate-e2e-db] applied ${tag}`);
}
console.log(`[migrate-e2e-db] up to date (${todo.length} applied this run).`);
