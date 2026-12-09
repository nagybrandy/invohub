// Sanity-checks the additive Phase 2 bank-import tables. No DB connection.
import { getTableConfig } from "drizzle-orm/pg-core";
import { bankMatch, bankMatchEvent, bankStatementImport, bankTransaction, schema } from "@/db/schema";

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

  it("adds matching state to bank_transaction", () => {
    expect(bankTransaction.status.default).toBe("unmatched");
    expect(bankTransaction.ignoreReason).toBeDefined();
    expect(bankTransaction.unallocatedAmount).toBeDefined();
    expect(bankTransaction.hint).toBeDefined();
  });

  it("keeps a pre-payment snapshot and undo audit on bank_match", () => {
    for (const col of ["prevInvoiceStatus", "prevPaidAmount", "prevPaidAt", "prevPaymentMethod", "undoneAt", "undoneByUserId", "appliedAmount", "kind", "reasons", "matcherVersion"] as const) {
      expect(bankMatch[col]).toBeDefined();
    }
    expect(bankMatch.decision.default).toBe("pending");
  });

  it("has an append-only bank_match_event table", () => {
    expect(schema.bankMatchEvent).toBe(bankMatchEvent);
    for (const col of ["action", "actor", "actorUserId", "detail", "matchId", "invoiceId"] as const) {
      expect(bankMatchEvent[col]).toBeDefined();
    }
    expect(bankMatchEvent.action.notNull).toBe(true);
  });

  it("keeps audit events when a transaction is deleted (no FK to bank_transaction), cascades on user erasure", () => {
    const fks = getTableConfig(bankMatchEvent).foreignKeys.map((fk) => fk.reference().foreignTable);
    expect(fks).toHaveLength(1);
    expect(getTableConfig(fks[0]).name).toBe("user");
  });
});
