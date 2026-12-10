// lib/release/review-account.ts
// Argument/env checks for scripts/create-review-account.mjs — the App Store / Play
// reviewer demo login. The account is seeded with lib/seed/demo-data.ts, whose company
// uses NAV "test" mode (shared InvoHub NAV test account), so a reviewer can never
// reach NAV production.

export type ReviewAccountPlan =
  | { ok: true; email: string; password: string; name: string; reseed: boolean }
  | { ok: false; error: string };

const MIN_PASSWORD = 12;

export function planReviewAccount(argv: string[], env: Record<string, string | undefined>): ReviewAccountPlan {
  if (!argv.includes("--confirm")) {
    return { ok: false, error: "Add --confirm: this writes a user and demo data to the database in DATABASE_URL." };
  }
  if (!env.DATABASE_URL) return { ok: false, error: "DATABASE_URL is not set." };
  const email = env.REVIEW_EMAIL?.trim().toLowerCase();
  if (!email) return { ok: false, error: "Set REVIEW_EMAIL (e.g. apple-review@invohub.hu)." };
  // seedDemoData wipes the account's own data before seeding, so the address must be
  // unmistakably a review account, never a real customer's.
  if (!/review/.test(email.split("@")[0] ?? "")) {
    return { ok: false, error: "REVIEW_EMAIL must be a dedicated review address whose local part contains \"review\"." };
  }
  const password = env.REVIEW_PASSWORD ?? "";
  if (!password) return { ok: false, error: "Set REVIEW_PASSWORD." };
  if (password.length < MIN_PASSWORD) return { ok: false, error: `REVIEW_PASSWORD must be at least ${MIN_PASSWORD} characters.` };
  return { ok: true, email, password, name: env.REVIEW_NAME?.trim() || "App Store Review", reseed: argv.includes("--reseed") };
}
