// lib/company/backfill.ts
// C1 (docs/plans/2026-12-04-webshop-plugins-and-company-import.md §2.3/3):
// fill the shared company_directory from the adószám of partners the accounts
// already have, through NAV queryTaxpayer with the platform's read-only lookup
// account. Companies only: sole proprietors / private taxable persons are never
// written by this sweep (they enter the directory only when someone looks their
// adószám up). A daily cap and a time budget keep it gentle on NAV.
//
// DB- and NAV-free: the store and the query are injected (see
// backfill-server.ts), so this logic is unit tested without @/db.
import type { CompanyLookupResult } from "@/lib/company/lookup";
import type { NavTaxpayerQueryResult } from "@/lib/nav/types";

export const DEFAULT_DAILY_CAP = 100;
const MAX_DAILY_CAP = 1000;
const MAX_FAILURES_IN_A_ROW = 3;
/** Stay well inside the serverless function limit. */
const DEFAULT_BUDGET_MS = 45_000;

export type BackfillDeps = {
  /** "production" writes; "test" is a dry run (NAV test answers are fictional). */
  environment: "test" | "production";
  cap: number;
  /** Up to `limit` distinct 8-digit törzsszám not yet (freshly) in the directory. */
  candidates(limit: number): Promise<string[]>;
  query(taxNumberBase: string): Promise<NavTaxpayerQueryResult>;
  save(taxNumberBase: string, row: CompanyLookupResult): Promise<void>;
  /** Production only: remember a törzsszám that is not a cacheable organisation (no name kept). */
  markChecked(taxNumberBase: string, outcome: BackfillSkipOutcome): Promise<void>;
  now?: () => number;
  budgetMs?: number;
};

export type BackfillSkipOutcome = "not_organisation" | "invalid";

export type BackfillResult = {
  checked: number;
  saved: number;
  skipped: number;
  failed: number;
  dryRun: boolean;
  wouldSave?: number;
  stoppedEarly?: true;
};

/** A NAV answer worth caching: a valid, named ORGANIZATION. Null otherwise. */
export function organisationRow(base: string, answer: NavTaxpayerQueryResult): CompanyLookupResult | null {
  if (!answer.valid || answer.incorporation !== "ORGANIZATION") return null;
  const name = answer.name?.trim();
  if (!name) return null;
  return {
    name,
    taxNumber: answer.vatCode && answer.countyCode ? `${base}-${answer.vatCode}-${answer.countyCode}` : base,
    zipCode: answer.zipCode,
    city: answer.city,
    address: answer.address,
    country: answer.country || "HU",
    incorporation: "ORGANIZATION",
  };
}

export async function runDirectoryBackfill(deps: BackfillDeps): Promise<BackfillResult> {
  const dryRun = deps.environment !== "production";
  const result: BackfillResult = { checked: 0, saved: 0, skipped: 0, failed: 0, dryRun };
  if (dryRun) result.wouldSave = 0;
  if (deps.cap <= 0) {
    delete result.wouldSave;
    return result;
  }

  const now = deps.now ?? Date.now;
  const deadline = now() + (deps.budgetMs ?? DEFAULT_BUDGET_MS);
  const bases = await deps.candidates(deps.cap);
  let failuresInARow = 0;

  for (const base of bases.slice(0, deps.cap)) {
    if (now() >= deadline || failuresInARow >= MAX_FAILURES_IN_A_ROW) {
      result.stoppedEarly = true;
      break;
    }
    result.checked++;
    let answer: NavTaxpayerQueryResult;
    try {
      answer = await deps.query(base);
      failuresInARow = 0;
    } catch {
      result.failed++;
      failuresInARow++;
      continue;
    }
    const row = organisationRow(base, answer);
    if (!row) {
      result.skipped++;
      if (!dryRun) await deps.markChecked(base, answer.valid ? "not_organisation" : "invalid");
    } else if (dryRun) {
      result.wouldSave = (result.wouldSave ?? 0) + 1;
    } else {
      await deps.save(base, row);
      result.saved++;
    }
  }
  return result;
}

type Env = Record<string, string | undefined>;

/** Off by default: the owner turns the sweep on (and sizes it) in the server environment. */
export function backfillConfigFromEnv(env: Env = process.env): { enabled: boolean; cap: number } {
  const enabled = env.COMPANY_DIRECTORY_BACKFILL?.trim() === "on";
  const parsed = Number.parseInt(env.COMPANY_DIRECTORY_BACKFILL_DAILY_CAP ?? "", 10);
  const cap = Number.isFinite(parsed) && parsed > 0 ? Math.min(parsed, MAX_DAILY_CAP) : DEFAULT_DAILY_CAP;
  return { enabled, cap };
}
