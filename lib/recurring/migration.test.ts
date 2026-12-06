import { readFileSync } from "fs";
import { join } from "path";

describe("migration 0019_recurring-invoices", () => {
  const sql = readFileSync(join(process.cwd(), "drizzle", "0019_recurring-invoices.sql"), "utf8");
  const statements = sql.split("--> statement-breakpoint").map((s) => s.trim()).filter(Boolean);

  it("is additive only: CREATE TABLE / CREATE INDEX / ADD CONSTRAINT, nothing destructive", () => {
    expect(sql).not.toMatch(/\bDROP\b|\bTRUNCATE\b|\bDELETE\s+FROM\b|\bRENAME\b|ALTER\s+COLUMN/i);
    for (const s of statements) {
      expect(s).toMatch(/^(CREATE TABLE|CREATE (UNIQUE )?INDEX|ALTER TABLE "recurring_invoice_(run|template)" ADD CONSTRAINT)/);
    }
  });

  it("only touches the two new tables", () => {
    expect(sql).toContain('CREATE TABLE "recurring_invoice_template"');
    expect(sql).toContain('CREATE TABLE "recurring_invoice_run"');
    expect(sql).not.toMatch(/ALTER TABLE "(invoice|client|company|user)"/);
  });

  it("has the unique period key and SET NULL on the run's template_id", () => {
    expect(sql).toContain('CREATE UNIQUE INDEX "recurring_run_template_period_unique_idx"');
    expect(sql).toMatch(/recurring_invoice_run_template_id_[a-z_]+_fk" FOREIGN KEY \("template_id"\)[^;]*ON DELETE set null/);
    expect(sql).toMatch(/"template_id" text,/);
  });
});

describe("missed runs need no migration", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const fs = require("fs") as typeof import("fs");

  it("no migration constrains recurring_invoice_run.status (no CHECK, no later change to the table)", () => {
    const files = fs.readdirSync(join(process.cwd(), "drizzle")).filter((f: string) => f.endsWith(".sql")).sort();
    expect(files).toContain("0019_recurring-invoices.sql");
    const recurring = readFileSync(join(process.cwd(), "drizzle", "0019_recurring-invoices.sql"), "utf8");
    expect(recurring).not.toMatch(/CHECK/i);
    for (const file of files.filter((f: string) => f > "0019_recurring-invoices.sql")) {
      expect(readFileSync(join(process.cwd(), "drizzle", file), "utf8")).not.toMatch(/recurring_invoice_run/);
    }
  });

  it("documents the missed status in the schema comment", () => {
    const schema = readFileSync(join(process.cwd(), "db", "schema.ts"), "utf8");
    expect(schema).toMatch(/created \| skipped[^\n]*\| missed/);
  });
});
