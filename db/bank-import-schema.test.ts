// Sanity-checks the additive Phase 2 bank-import tables. No DB connection.
import { getTableConfig } from "drizzle-orm/pg-core";
import { bankMatch, bankStatementImport, bankTransaction, schema } from "@/db/schema";

describe("db/schema bank import tables", () => {
  it("registers the three tables on the schema object", () => {
    expect(schema.bankStatementImport).toBe(bankStatementImport);
    expect(schema.bankTransaction).toBe(bankTransaction);
    expect(schema.bankMatch).toBe(bankMatch);
  });

  it("has a unique (user_id, own_account, dedupe_key) index on bank_transaction", () => {
    const cfg = getTableConfig(bankTransaction);
    const idx = cfg.indexes.find(
      (i) => i.config.name === "bank_transaction_user_dedupe_unique_idx"
    );
    expect(idx?.config.unique).toBe(true);
    expect(idx?.config.columns.map((c) => (c as { name: string }).name)).toEqual([
      "user_id",
      "own_account",
      "dedupe_key",
    ]);
  });

  it("stores amount as numeric and source defaults to file", () => {
    expect(bankTransaction.amount.getSQLType()).toMatch(/numeric\(18, ?5\)/);
    expect(bankTransaction.source.default).toBe("file");
  });

  it("records decision, decider and time on bank_match", () => {
    expect(bankMatch.decision).toBeDefined();
    expect(bankMatch.decidedByUserId).toBeDefined();
    expect(bankMatch.decidedAt).toBeDefined();
  });
});
