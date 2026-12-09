// scripts/lib/e2e-migrations.cjs
// Pure helpers for scripts/migrate-e2e-db.mjs: which drizzle migrations the
// CI scratch database (invohub-e2e) still needs, and a guard that refuses
// anything that is not additive. Never used against production.

/**
 * The scratch DB was created with `drizzle-kit push` at this migration
 * (2026-12-09); everything up to and including it is already in its schema.
 */
const BASELINE_TAG = "0023_user-terms-accepted";

/** Migration tags after the baseline that are not recorded as applied, in journal order. */
function pendingTags(journal, applied) {
  const tags = journal.entries.map((e) => e.tag);
  const start = tags.indexOf(BASELINE_TAG) + 1;
  return tags.slice(start).filter((tag) => !applied.has(tag));
}

function splitStatements(sql) {
  return sql
    .split("--> statement-breakpoint")
    .map((s) => s.trim())
    .filter(Boolean);
}

/** True for anything that can lose data or rewrite existing columns. */
function destructiveStatement(stmt) {
  const s = stmt.replace(/\s+/g, " ").toUpperCase();
  return (
    /\bDROP\b/.test(s) ||
    /\bRENAME\b/.test(s) ||
    /\bTRUNCATE\b/.test(s) ||
    /^DELETE\b/.test(s) ||
    /\bALTER COLUMN\b.*\b(SET DATA TYPE|TYPE)\b/.test(s)
  );
}

/** Postgres "already exists" codes: the object is there, so the statement counts as applied. */
const ALREADY_EXISTS = new Set(["42P07", "42701", "42710", "42P06"]);
function isAlreadyAppliedError(error) {
  return Boolean(error && typeof error === "object" && ALREADY_EXISTS.has(error.code));
}

module.exports = { BASELINE_TAG, pendingTags, splitStatements, destructiveStatement, isAlreadyAppliedError };
