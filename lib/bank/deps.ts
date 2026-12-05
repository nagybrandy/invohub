// lib/bank/deps.ts
// Drizzle + invoice-service wiring for lib/bank/reconcile.ts (server only).
// Every query filters by user_id; ids from callers are never trusted alone.
import { and, count, desc, eq, inArray } from "drizzle-orm";
import { db as realDb } from "@/db";
import { runInTransaction, type DbTransaction } from "@/db/transaction";
import { bankMatch, bankMatchEvent, bankStatementImport, bankTransaction } from "@/db/schema";
import { calculateInvoiceTotals } from "@/lib/invoices/calculations";
import { createId } from "@/lib/id";
import {
  listAllInvoices,
  lockInvoicesForUpdate,
  markInvoicePaid,
  markInvoicePaidLocked,
  reverseInvoicePaymentLocked,
} from "@/lib/invoices/service";
import { numberToMinor } from "@/lib/bank/money";
import type { Invoice } from "@/lib/invoices/types";
import type {
  BankDeps,
  BankInvoice,
  BankRepo,
  EventRow,
  ImportRow,
  MatchPatch,
  MatchRow,
  TxPatch,
  TxRow,
  TxStatus,
} from "@/lib/bank/types";

const iso = (d: Date | null) => (d ? d.toISOString() : null);
const toDate = (s: string | null | undefined) => (s ? new Date(s) : null);

function txFromDb(r: typeof bankTransaction.$inferSelect): TxRow {
  return {
    id: r.id,
    userId: r.userId,
    importId: r.importId,
    source: r.source as TxRow["source"],
    dedupeKey: r.dedupeKey,
    ownAccount: r.ownAccount,
    bookingDate: r.bookingDate,
    valueDate: r.valueDate,
    amount: r.amount,
    currency: r.currency,
    counterpartyName: r.counterpartyName,
    counterpartyAccount: r.counterpartyAccount,
    remittanceUnstructured: r.remittanceUnstructured,
    remittanceStructured: r.remittanceStructured,
    bankRef: r.bankRef,
    endToEndId: r.endToEndId,
    status: r.status as TxStatus,
    ignoreReason: r.ignoreReason as TxRow["ignoreReason"],
    unallocatedAmount: r.unallocatedAmount,
    hint: r.hint as TxRow["hint"],
  };
}

function matchFromDb(r: typeof bankMatch.$inferSelect): MatchRow {
  return {
    id: r.id,
    userId: r.userId,
    transactionId: r.transactionId,
    invoiceId: r.invoiceId,
    confidence: r.confidence,
    score: r.score,
    decision: r.decision as MatchRow["decision"],
    decidedByUserId: r.decidedByUserId,
    decidedAt: iso(r.decidedAt),
    appliedAmount: r.appliedAmount,
    appliedCurrency: r.appliedCurrency,
    kind: r.kind as MatchRow["kind"],
    reasons: r.reasons,
    matcherVersion: r.matcherVersion,
    prevInvoiceStatus: r.prevInvoiceStatus,
    prevPaidAmount: r.prevPaidAmount,
    prevPaidAt: iso(r.prevPaidAt),
    prevPaymentMethod: r.prevPaymentMethod,
    undoneAt: iso(r.undoneAt),
    undoneByUserId: r.undoneByUserId,
  };
}

function matchPatchToDb(p: MatchPatch) {
  const { decidedAt, prevPaidAt, undoneAt, ...rest } = p;
  return {
    ...rest,
    ...(decidedAt !== undefined && { decidedAt: toDate(decidedAt) }),
    ...(prevPaidAt !== undefined && { prevPaidAt: toDate(prevPaidAt) }),
    ...(undoneAt !== undefined && { undoneAt: toDate(undoneAt) }),
  };
}

type Exec = typeof realDb;

export function makeBankRepo(db: Exec): BankRepo {
  return {
  async insertImport(row: ImportRow) {
    await db.insert(bankStatementImport).values(row);
  },
  async updateImport(userId, id, counts) {
    await db
      .update(bankStatementImport)
      .set(counts)
      .where(and(eq(bankStatementImport.id, id), eq(bankStatementImport.userId, userId)));
  },
  async insertTransactions(rows) {
    if (rows.length === 0) return [];
    const inserted = await db
      .insert(bankTransaction)
      .values(
        rows.map((r) => ({
          ...r,
          ignoredAt: null,
          ignoredByUserId: null,
        }))
      )
      .onConflictDoNothing()
      .returning({ id: bankTransaction.id });
    return inserted.map((r) => r.id);
  },
  async getTransaction(userId, id) {
    const [r] = await db
      .select()
      .from(bankTransaction)
      .where(and(eq(bankTransaction.id, id), eq(bankTransaction.userId, userId)));
    return r ? txFromDb(r) : null;
  },
  async listTransactions(userId, filter) {
    const conds = [eq(bankTransaction.userId, userId)];
    if (filter?.statuses?.length) conds.push(inArray(bankTransaction.status, filter.statuses));
    if (filter?.ids?.length) conds.push(inArray(bankTransaction.id, filter.ids));
    if (filter?.importId) conds.push(eq(bankTransaction.importId, filter.importId));
    let q = db
      .select()
      .from(bankTransaction)
      .where(and(...conds))
      .orderBy(desc(bankTransaction.bookingDate), desc(bankTransaction.id))
      .$dynamic();
    if (filter?.limit) q = q.limit(filter.limit);
    if (filter?.offset) q = q.offset(filter.offset);
    return (await q).map(txFromDb);
  },
  async countByStatus(userId) {
    const rows = await db
      .select({ status: bankTransaction.status, n: count() })
      .from(bankTransaction)
      .where(eq(bankTransaction.userId, userId))
      .groupBy(bankTransaction.status);
    const out: Partial<Record<TxStatus, number>> = {};
    for (const r of rows) out[r.status as TxStatus] = Number(r.n);
    return out;
  },
  async listImports(userId) {
    const rows = await db
      .select()
      .from(bankStatementImport)
      .where(eq(bankStatementImport.userId, userId))
      .orderBy(desc(bankStatementImport.createdAt))
      .limit(50);
    return rows.map((r) => ({
      id: r.id,
      userId: r.userId,
      format: r.format as ImportRow["format"],
      bank: r.bank,
      fileName: r.fileName,
      totalCount: r.totalCount,
      newCount: r.newCount,
      duplicateCount: r.duplicateCount,
      createdAt: r.createdAt.toISOString(),
    }));
  },
  async updateTransaction(userId: string, id: string, patch: TxPatch) {
    const { ignoredAt, ...rest } = patch;
    await db
      .update(bankTransaction)
      .set({ ...rest, ...(ignoredAt !== undefined && { ignoredAt: toDate(ignoredAt) }) })
      .where(and(eq(bankTransaction.id, id), eq(bankTransaction.userId, userId)));
  },
  async claimTransactionStatus(userId, id, from, to) {
    const changed = await db
      .update(bankTransaction)
      .set({ status: to })
      .where(and(eq(bankTransaction.id, id), eq(bankTransaction.userId, userId), inArray(bankTransaction.status, from)))
      .returning({ id: bankTransaction.id });
    return changed.length === 1;
  },
  async listMatches(userId, filter) {
    const conds = [eq(bankMatch.userId, userId)];
    if (filter?.transactionId) conds.push(eq(bankMatch.transactionId, filter.transactionId));
    return (await db.select().from(bankMatch).where(and(...conds))).map(matchFromDb);
  },
  async getMatch(userId, id) {
    const [r] = await db.select().from(bankMatch).where(and(eq(bankMatch.id, id), eq(bankMatch.userId, userId)));
    return r ? matchFromDb(r) : null;
  },
  async insertMatch(row) {
    const { decidedAt, prevPaidAt, undoneAt, ...rest } = row;
    await db.insert(bankMatch).values({
      ...rest,
      decidedAt: toDate(decidedAt),
      prevPaidAt: toDate(prevPaidAt),
      undoneAt: toDate(undoneAt),
    });
  },
  async updateMatchGuarded(userId, id, from, patch) {
    const changed = await db
      .update(bankMatch)
      .set(matchPatchToDb(patch))
      .where(and(eq(bankMatch.id, id), eq(bankMatch.userId, userId), inArray(bankMatch.decision, from)))
      .returning({ id: bankMatch.id });
    return changed.length > 0;
  },
  // Append-only: this repo never updates or deletes bank_match_event rows.
  async insertEvent(row: EventRow) {
    await db.insert(bankMatchEvent).values({ ...row, createdAt: new Date(row.createdAt) });
  },
  async listEvents(userId, transactionId) {
    const rows = await db
      .select()
      .from(bankMatchEvent)
      .where(and(eq(bankMatchEvent.userId, userId), eq(bankMatchEvent.transactionId, transactionId)))
      .orderBy(bankMatchEvent.createdAt);
    return rows.map((r) => ({
      ...r,
      action: r.action as EventRow["action"],
      actor: r.actor as EventRow["actor"],
      createdAt: r.createdAt.toISOString(),
    }));
  },
  };
}

export const drizzleBankRepo: BankRepo = makeBankRepo(realDb);

function toBankInvoice(i: Invoice): BankInvoice {
  return {
    id: i.id,
    invoiceNumber: i.invoiceNumber,
    clientName: i.clientName,
    documentType: i.documentType,
    status: i.status,
    currency: i.currency,
    issueDate: i.issueDate,
    dueDate: i.dueDate,
    totalMinor: numberToMinor(calculateInvoiceTotals(i.lineItems).totalAmount),
    paidMinor: numberToMinor(i.paidAmount ?? 0),
    paidAt: i.paidAt ?? null,
    paymentMethod: i.paymentMethod ?? null,
  };
}

/** Deps bound to a runInTransaction `tx`: every write shares that one transaction. */
function txBankDeps(tx: DbTransaction): BankDeps {
  const self: BankDeps = {
    repo: makeBankRepo(tx as unknown as Exec),
    async loadInvoices(userId) {
      return (await listAllInvoices(userId)).map(toBankInvoice);
    },
    async lockInvoices(userId, ids) {
      return (await lockInvoicesForUpdate(tx, userId, ids)).map(toBankInvoice);
    },
    async markPaid(userId, invoiceId, input) {
      const [existing] = await lockInvoicesForUpdate(tx, userId, [invoiceId]);
      if (!existing) return false;
      await markInvoicePaidLocked(tx, userId, existing, {
        paidAmount: input.paidAmountMinor / 100,
        paidAt: input.paidAt,
      });
      return true;
    },
    async reversePayment(userId, invoiceId, input) {
      const [existing] = await lockInvoicesForUpdate(tx, userId, [invoiceId]);
      if (!existing) return { ok: false, reason: "not_found" };
      const res = await reverseInvoicePaymentLocked(tx, userId, existing, {
        amount: input.amountMinor / 100,
        restore: input.restore
          ? {
              status: input.restore.status,
              paidAmount: input.restore.paidAmountMinor / 100,
              paidAt: input.restore.paidAt,
              paymentMethod: input.restore.paymentMethod,
            }
          : undefined,
      });
      return res.ok ? { ok: true } : { ok: false, reason: res.reason };
    },
    // Already inside a transaction: nested calls simply join it.
    transaction: (fn) => fn(self),
    newId: createId,
    now: () => new Date(),
  };
  return self;
}

export const defaultBankDeps: BankDeps = {
  repo: drizzleBankRepo,
  async loadInvoices(userId) {
    return (await listAllInvoices(userId)).map(toBankInvoice);
  },
  // Outside a transaction there is nothing to hold a lock; the services only
  // lock inside `transaction`, which hands them txBankDeps.
  async lockInvoices(userId) {
    return (await listAllInvoices(userId)).map(toBankInvoice);
  },
  async markPaid(userId, invoiceId, input) {
    const updated = await markInvoicePaid(userId, invoiceId, {
      paidAmount: input.paidAmountMinor / 100,
      paidAt: input.paidAt,
    });
    return updated !== null;
  },
  async reversePayment() {
    throw new Error("reversePayment must run inside deps.transaction");
  },
  transaction: (fn) => runInTransaction((tx) => fn(txBankDeps(tx))),
  newId: createId,
  now: () => new Date(),
};
