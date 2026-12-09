// scripts/lib/e2e-migrations.test.ts
const {
  BASELINE_TAG,
  pendingTags,
  splitStatements,
  destructiveStatement,
  isAlreadyAppliedError,
} = require("./e2e-migrations.cjs");

const journal = {
  entries: [
    { idx: 22, tag: "0022_user-ai-consent" },
    { idx: 23, tag: "0023_user-terms-accepted" },
    { idx: 24, tag: "0024_company-directory-backfill-check" },
    { idx: 25, tag: "0025_company-directory-exclusion" },
  ],
};

describe("pendingTags", () => {
  it("never re-runs anything at or before the baseline the scratch DB was pushed at", () => {
    expect(BASELINE_TAG).toBe("0023_user-terms-accepted");
    expect(pendingTags(journal, new Set())).toEqual([
      "0024_company-directory-backfill-check",
      "0025_company-directory-exclusion",
    ]);
  });

  it("skips migrations already recorded as applied, keeping journal order", () => {
    expect(pendingTags(journal, new Set(["0024_company-directory-backfill-check"]))).toEqual([
      "0025_company-directory-exclusion",
    ]);
  });
});

describe("splitStatements", () => {
  it("splits drizzle's statement breakpoints and drops empty pieces", () => {
    const sql = 'ALTER TABLE "a" ADD COLUMN "b" text;--> statement-breakpoint\nCREATE INDEX "i" ON "a" ("b");\n';
    expect(splitStatements(sql)).toEqual(['ALTER TABLE "a" ADD COLUMN "b" text;', 'CREATE INDEX "i" ON "a" ("b");']);
  });
});

describe("destructiveStatement", () => {
  it.each([
    'DROP TABLE "x";',
    'ALTER TABLE "x" DROP COLUMN "y";',
    'ALTER TABLE "x" RENAME COLUMN "y" TO "z";',
    'ALTER TABLE "x" ALTER COLUMN "y" SET DATA TYPE integer;',
    'TRUNCATE "x";',
    'DELETE FROM "x";',
  ])("flags %s", (stmt) => {
    expect(destructiveStatement(stmt)).toBe(true);
  });

  it.each([
    'CREATE TABLE "x" ("id" text PRIMARY KEY NOT NULL);',
    'ALTER TABLE "x" ADD COLUMN "y" text;',
    'ALTER TABLE "x" ADD CONSTRAINT "f" FOREIGN KEY ("y") REFERENCES "public"."z"("id") ON DELETE cascade ON UPDATE no action;',
    'CREATE UNIQUE INDEX "u" ON "x" USING btree ("y");',
  ])("allows %s", (stmt) => {
    expect(destructiveStatement(stmt)).toBe(false);
  });
});

describe("isAlreadyAppliedError", () => {
  it("treats Postgres 'already exists' codes as applied", () => {
    for (const code of ["42P07", "42701", "42710", "42P06"]) expect(isAlreadyAppliedError({ code })).toBe(true);
    expect(isAlreadyAppliedError({ code: "42601" })).toBe(false);
    expect(isAlreadyAppliedError(new Error("x"))).toBe(false);
  });
});
