#!/usr/bin/env node
// scripts/create-review-account.mjs
// Creates the App Store / Google Play reviewer demo login and fills it with demo data
// (clients, invoices, receipts). The demo company uses NAV "test" mode (the shared
// InvoHub NAV test account), so nothing the reviewer does can reach NAV production.
//
// The store build talks to the production API, so the owner runs this ONCE against the
// production database, deliberately. Agents and CI must never run it.
//
// Usage:
//   DATABASE_URL=postgresql://... \
//   REVIEW_EMAIL=apple-review@invohub.hu \
//   REVIEW_PASSWORD='at-least-12-characters' \
//     npm run create-review-account -- --confirm
//
// --reseed  wipe and re-seed the demo data of an existing review account.
import { config } from "dotenv";
import { planReviewAccount } from "../lib/release/review-account.ts";

config({ path: ".env" });

async function main() {
  const plan = planReviewAccount(process.argv.slice(2), process.env);
  if (!plan.ok) {
    console.error(plan.error);
    process.exit(1);
  }

  const { auth } = await import("../lib/auth.ts");
  const { seedDemoData } = await import("../lib/seed/demo-data.ts");
  const { neon } = await import("@neondatabase/serverless");
  const sql = neon(process.env.DATABASE_URL);

  const existing = await sql`SELECT id FROM "user" WHERE email = ${plan.email} LIMIT 1`;
  let userId;
  if (existing.length > 0) {
    if (!plan.reseed) {
      console.error(`${plan.email} already exists. Re-run with --reseed to reset its demo data.`);
      process.exit(1);
    }
    userId = existing[0].id;
    console.log(`Reusing ${plan.email} (${userId}).`);
  } else {
    const result = await auth.api.signUpEmail({ body: { name: plan.name, email: plan.email, password: plan.password, termsAcceptedAt: new Date().toISOString() } });
    userId = result.user.id;
    // A reviewer cannot open a verification e-mail.
    await sql`UPDATE "user" SET email_verified = true WHERE id = ${userId}`;
    console.log(`Created ${plan.email} (${userId}).`);
  }

  const seeded = await seedDemoData(userId);
  console.log(JSON.stringify(seeded, null, 2));
  console.log("Done. Put this e-mail and password into App Store Connect → App Review Information.");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
