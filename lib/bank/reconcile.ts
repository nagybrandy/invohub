// lib/bank/reconcile.ts
// Bank statement reconciliation service (server only, no UI):
//   parse -> dedupe-insert -> score -> decide -> confirm via markInvoicePaid | queue for review.
// No route calls markInvoicePaid directly; everything goes through here.
//
// Owner decisions (final):
//  - Only an exact, unambiguous match may auto-confirm (lib/bank-matching/auto-confirm.ts).
//  - A shortfall is a PARTIAL payment: the invoice stays "partially_paid" with
//    the remaining debt open. There is no "waive the difference" path.
//  - Paid date = the transaction's booking date (könyvelés napja, what the
//    accountant reconciles against), falling back to the value date only when
//    the booking date is missing (owner decision 2026-12-05).
//  - Every state change that touches an invoice runs inside ONE database
//    transaction (deps.transaction): claim the bank transaction with a guarded
//    status UPDATE, lock the invoice rows FOR UPDATE, re-check what is still
//    open, then write. A failure rolls everything back; the failure itself is
//    recorded as an event afterwards.
//  - No MNB exchange-rate suggestion; cross-currency transfers are review-only
//    and cannot be confirmed in v1 (422 currency mismatch).
import { decideAutoConfirm, isOpenInvoice, type AutoInvoice, type AutoTx } from "@/lib/bank-matching/auto-confirm";
import { remittanceContainsInvoiceNumber, uniqueSimilarInvoiceIds } from "@/lib/bank-matching/normalize";
import { scoreTransactionAgainstInvoice } from "@/lib/bank-matching/score";
import type { MatchableInvoice } from "@/lib/bank-matching/types";
import { parseCamt053 } from "@/lib/bank-import/camt053";
import { detectBankFormat, parseBankCsv, type BankId } from "@/lib/bank-import/csv";
import { assignDedupeKeys } from "@/lib/bank-import/dedupe";
import type { BankTransaction as ParsedTx, SkippedRow } from "@/lib/bank-import/types";
import { parseCsv } from "@/lib/bank-import/csv/reader";
import { fromMinor, toMinor } from "@/lib/bank/money";
import {
  BankError,
  type BankDeps,
  type BankInvoice,
  type EventAction,
  type MatchDecision,
  type MatchKind,
  type MatchRow,
  type TxRow,
} from "@/lib/bank/types";

export const MATCHER_VERSION = "1";
export const MAX_IMPORT_CHARS = 5 * 1024 * 1024;
const MAX_CANDIDATES = 5;

export type Actor = { type: "system" } | { type: "user"; userId: string };

const outstandingMinor = (i: BankInvoice) => i.totalMinor - i.paidMinor;
const txMinor = (t: TxRow) => toMinor(t.amount) ?? 0;
const remittanceOf = (t: TxRow) =>
  [t.remittanceUnstructured, t.remittanceStructured].filter(Boolean).join(" ");
const isOpen = (i: BankInvoice) =>
  isOpenInvoice(toAutoInvoice(i));
export function paidDateOf(t: Pick<TxRow, "bookingDate" | "valueDate">): string {
  return t.bookingDate || t.valueDate || "";
}
const paidDate = paidDateOf;

function toAutoInvoice(i: BankInvoice): AutoInvoice {
  return {
    id: i.id,
    invoiceNumber: i.invoiceNumber,
    currency: i.currency,
    outstandingMinor: outstandingMinor(i),
    paidMinor: i.paidMinor,
    documentType: i.documentType,
    status: i.status,
  };
}

async function logEvent(
  userId: string,
  deps: BankDeps,
  e: {
    transactionId: string;
    action: EventAction;
    actor: Actor;
    matchId?: string | null;
    invoiceId?: string | null;
    detail?: unknown;
  }
) {
  await deps.repo.insertEvent({
    id: deps.newId(),
    userId,
    transactionId: e.transactionId,
    matchId: e.matchId ?? null,
    invoiceId: e.invoiceId ?? null,
    action: e.action,
    actor: e.actor.type,
    actorUserId: e.actor.type === "user" ? e.actor.userId : null,
    detail: e.detail === undefined ? null : JSON.stringify(e.detail),
    createdAt: deps.now().toISOString(),
  });
}

/** `${transactionId}|${invoiceId}` for every pair a human rejected or undid. */
export async function blockedPairsFor(userId: string, deps: BankDeps): Promise<string[]> {
  const matches = await deps.repo.listMatches(userId);
  return matches
    .filter((m) => m.decision === "rejected" || m.decision === "undone")
    .map((m) => `${m.transactionId}|${m.invoiceId}`);
}

// ---------------------------------------------------------------- import

type ParsedFile = {
  format: "camt053" | "csv";
  bank: string | null;
  transactions: ParsedTx[];
  skipped: SkippedRow[];
};

function parseFile(input: { content: string; bank?: BankId }): ParsedFile {
  if (input.content.length > MAX_IMPORT_CHARS) throw new BankError("too_large", 400);
  const trimmed = input.content.replace(/^﻿/, "").trimStart();
  if (!trimmed) throw new BankError("unreadable_file", 400, "empty file");
  if (trimmed.startsWith("<")) {
    try {
      const r = parseCamt053(trimmed);
      return { format: "camt053", bank: null, transactions: r.transactions, skipped: [] };
    } catch (e) {
      const msg = e instanceof Error ? e.message : "";
      throw new BankError(/Not a camt\.053/.test(msg) ? "unknown_format" : "unreadable_file", 400, msg);
    }
  }
  const rows = parseCsv(trimmed);
  const bank = input.bank ?? (rows[0] ? detectBankFormat(rows[0]) : null);
  if (!bank) throw new BankError("unknown_format", 400);
  try {
    const r = parseBankCsv(trimmed, bank);
    return { format: "csv", bank: r.bank, transactions: r.transactions, skipped: r.skipped };
  } catch (e) {
    throw new BankError("unreadable_file", 400, e instanceof Error ? e.message : undefined);
  }
}

export type ImportCounts = {
  total: number;
  new: number;
  duplicate: number;
  skipped: number;
  autoConfirmed: number;
  needsReview: number;
  unmatched: number;
  ignored: number;
};

export async function importStatement(
  userId: string,
  input: { fileName: string | null; content: string; bank?: BankId },
  deps: BankDeps
): Promise<{ importId: string; counts: ImportCounts; skippedRows: SkippedRow[] }> {
  const parsed = parseFile(input); // throws before anything is stored
  const keyed = assignDedupeKeys(parsed.transactions);
  const importId = deps.newId();
  await deps.repo.insertImport({
    id: importId,
    userId,
    format: parsed.format,
    bank: parsed.bank,
    fileName: input.fileName,
    totalCount: keyed.length,
    newCount: 0,
    duplicateCount: 0,
  });

  const rows: TxRow[] = keyed.map((k) => {
    const credit = (toMinor(k.amount) ?? 0) > 0;
    return {
      id: deps.newId(),
      userId,
      importId,
      source: "file",
      dedupeKey: k.dedupeKey,
      ownAccount: k.ownAccount ?? "",
      bookingDate: k.bookingDate,
      valueDate: k.valueDate,
      amount: k.amount,
      currency: k.currency,
      counterpartyName: k.counterpartyName,
      counterpartyAccount: k.counterpartyAccount,
      remittanceUnstructured: k.remittanceUnstructured,
      remittanceStructured: k.remittanceStructured,
      bankRef: k.bankRef,
      endToEndId: k.endToEndId,
      status: credit ? "unmatched" : "ignored",
      ignoreReason: credit ? null : "debit",
      unallocatedAmount: null,
      hint: null,
    };
  });

  const insertedIds = new Set(await deps.repo.insertTransactions(rows));
  const fresh = rows.filter((r) => insertedIds.has(r.id));
  await deps.repo.updateImport(userId, importId, {
    totalCount: rows.length,
    newCount: fresh.length,
    duplicateCount: rows.length - fresh.length,
  });
  for (const t of fresh) {
    await logEvent(userId, deps, { transactionId: t.id, action: "imported", actor: { type: "system" }, detail: { importId } });
  }

  const outcome = await runMatching(
    userId,
    fresh.filter((t) => t.status === "unmatched"),
    deps
  );
  return {
    importId,
    skippedRows: parsed.skipped,
    counts: {
      total: rows.length,
      new: fresh.length,
      duplicate: rows.length - fresh.length,
      skipped: parsed.skipped.length,
      autoConfirmed: outcome.autoConfirmed,
      needsReview: outcome.needsReview,
      unmatched: outcome.unmatched,
      ignored: fresh.filter((t) => t.status === "ignored").length,
    },
  };
}

function kindFor(amountMinor: number, outstanding: number): MatchKind {
  if (amountMinor < outstanding) return "partial";
  if (amountMinor > outstanding) return "overpayment";
  return "full";
}

async function runMatching(userId: string, txs: TxRow[], deps: BankDeps) {
  const outcome = { autoConfirmed: 0, needsReview: 0, unmatched: 0 };
  if (txs.length === 0) return outcome;

  const invoices = await deps.loadInvoices(userId);
  const open = invoices.filter(isOpen);
  const runIds = new Set(txs.map((t) => t.id));

  // Stored context for the set-level gate.
  const stored = await deps.repo.listMatches(userId);
  const blockedPairs = new Set(
    stored.filter((m) => m.decision === "rejected" || m.decision === "undone").map((m) => `${m.transactionId}|${m.invoiceId}`)
  );
  const txWithActiveMatch = new Set(
    stored.filter((m) => m.decision === "auto" || m.decision === "confirmed").map((m) => m.transactionId)
  );
  const waiting = await deps.repo.listTransactions(userId, { statuses: ["needs_review", "unmatched"] });
  const storedCompetitors: Record<string, string[]> = {};
  for (const t of waiting) {
    if (runIds.has(t.id) || txMinor(t) <= 0) continue;
    for (const inv of open) {
      if (remittanceContainsInvoiceNumber(remittanceOf(t), inv.invoiceNumber)) {
        (storedCompetitors[inv.id] ??= []).push(t.id);
      }
    }
  }

  const autoTxs: AutoTx[] = txs.map((t) => ({
    id: t.id,
    amountMinor: txMinor(t),
    currency: t.currency,
    remittance: remittanceOf(t),
  }));
  const decisions = decideAutoConfirm(autoTxs, invoices.map(toAutoInvoice), {
    blockedPairs,
    txWithActiveMatch,
    storedCompetitors,
  });

  for (const tx of txs) {
    const autoInvoiceId = decisions.get(tx.id);
    if (autoInvoiceId) {
      try {
        await deps.transaction(async (d) => {
          // Claim the transaction first (guarded UPDATE), then lock + re-check the invoice.
          if (!(await d.repo.claimTransactionStatus(userId, tx.id, ["unmatched"], "auto_confirmed"))) {
            throw new BankError("conflict", 409, "transaction already handled");
          }
          const [fresh] = await d.lockInvoices(userId, [autoInvoiceId]);
          if (
            !fresh ||
            !isOpen(fresh) ||
            fresh.paidMinor !== 0 ||
            fresh.currency !== tx.currency ||
            outstandingMinor(fresh) !== txMinor(tx)
          ) {
            throw new BankError("conflict", 409, "invoice changed");
          }
          await applyMatch(userId, tx, fresh, txMinor(tx), "auto", { type: "system" }, "full", undefined, d, {
            remittance: remittanceOf(tx),
            outstanding: fromMinor(outstandingMinor(fresh)),
            reasons: ["amount_equal", "invoice_number_in_remittance"],
            matcherVersion: MATCHER_VERSION,
          });
        });
        outcome.autoConfirmed++;
        continue;
      } catch (e) {
        if (!(e instanceof BankError)) throw e;
        // Rolled back: the transaction is untouched and goes to the review queue.
      }
    }

    const candidates = candidateInvoices(tx, open).filter((c) => !blockedPairs.has(`${tx.id}|${c.invoice.id}`));
    let created = 0;
    for (const c of candidates.slice(0, MAX_CANDIDATES)) {
      await deps.repo.insertMatch(
        emptyMatch(deps, userId, tx.id, c.invoice.id, {
          confidence: c.confidence,
          score: c.score,
          reasons: JSON.stringify(c.reasons),
          kind: kindFor(txMinor(tx), outstandingMinor(c.invoice)),
          appliedCurrency: c.invoice.currency,
        })
      );
      created++;
    }
    if (created > 0) {
      await deps.repo.updateTransaction(userId, tx.id, { status: "needs_review" });
      outcome.needsReview++;
    } else {
      await deps.repo.updateTransaction(userId, tx.id, { status: "unmatched", hint: hintFor(tx, invoices) });
      outcome.unmatched++;
    }
  }
  return outcome;
}

type Cand = { invoice: BankInvoice; score: number; confidence: string; reasons: string[] };

/** Scorer candidates plus a reference-based one for amounts the scorer window rejects. */
function candidateInvoices(tx: TxRow, open: BankInvoice[]): Cand[] {
  const matcherTx = {
    id: tx.id,
    amount: txMinor(tx) / 100,
    currency: tx.currency,
    bookedAt: tx.bookingDate,
    counterpartyName: tx.counterpartyName ?? "",
    remittanceInfo: remittanceOf(tx),
  };
  const out: Cand[] = [];
  const similar = uniqueSimilarInvoiceIds(remittanceOf(tx), open);
  for (const inv of open) {
    const mi: MatchableInvoice = {
      id: inv.id,
      invoiceNumber: inv.invoiceNumber,
      clientName: inv.clientName,
      totalAmount: inv.totalMinor / 100,
      outstandingAmount: outstandingMinor(inv) / 100,
      currency: inv.currency,
      issueDate: inv.issueDate,
      dueDate: inv.dueDate,
      status: "sent",
    };
    const scored = scoreTransactionAgainstInvoice(matcherTx, mi, { similarInvoiceNumber: similar.has(inv.id) });
    if (scored && scored.score >= 45) {
      out.push({ invoice: inv, score: scored.score, confidence: scored.confidence, reasons: scored.reasons });
    } else if (
      tx.currency === inv.currency &&
      remittanceContainsInvoiceNumber(remittanceOf(tx), inv.invoiceNumber)
    ) {
      // Partial / over-payment that cites the invoice: always review, never auto.
      out.push({ invoice: inv, score: 40, confidence: "medium", reasons: ["invoice_number_in_remittance"] });
    } else if (tx.currency === inv.currency && similar.has(inv.id)) {
      // Same, but the number has a typo: weaker evidence, still review only.
      out.push({ invoice: inv, score: 30, confidence: "low", reasons: ["invoice_number_similar"] });
    }
  }
  return out.sort(
    (a, b) =>
      b.score - a.score ||
      Number(b.reasons.includes("invoice_number_in_remittance")) - Number(a.reasons.includes("invoice_number_in_remittance")) ||
      a.invoice.dueDate.localeCompare(b.invoice.dueDate) ||
      a.invoice.id.localeCompare(b.invoice.id)
  );
}

function hintFor(tx: TxRow, invoices: BankInvoice[]): TxRow["hint"] {
  const text = remittanceOf(tx);
  const cited = invoices.filter((i) => remittanceContainsInvoiceNumber(text, i.invoiceNumber));
  if (cited.some((i) => i.documentType === "proforma" || i.status === "proforma")) return "referencesProforma";
  if (cited.some((i) => i.status === "cancelled" || i.documentType === "storno")) return "referencesCancelled";
  // No cross-currency matching in v1: point the user at the invoice instead.
  if (cited.some((i) => isOpen(i) && i.currency !== tx.currency)) return "referencesOtherCurrency";
  return null;
}

function emptyMatch(
  deps: BankDeps,
  userId: string,
  transactionId: string,
  invoiceId: string,
  over: Partial<MatchRow> = {}
): MatchRow {
  return {
    id: deps.newId(),
    userId,
    transactionId,
    invoiceId,
    confidence: "manual",
    score: 0,
    decision: "pending",
    decidedByUserId: null,
    decidedAt: null,
    appliedAmount: null,
    appliedCurrency: null,
    kind: null,
    reasons: null,
    matcherVersion: MATCHER_VERSION,
    prevInvoiceStatus: null,
    prevPaidAmount: null,
    prevPaidAt: null,
    prevPaymentMethod: null,
    undoneAt: null,
    undoneByUserId: null,
    ...over,
  };
}

// ---------------------------------------------------------------- apply / confirm

/**
 * Must run inside deps.transaction. Guarded match write -> snapshot ->
 * markInvoicePaid -> event. The guarded UPDATE is the idempotency barrier;
 * a payment failure throws and the surrounding transaction rolls EVERYTHING
 * back, so an invoice is never left paid while its match is pending.
 */
async function applyMatch(
  userId: string,
  tx: TxRow,
  inv: BankInvoice,
  appliedMinor: number,
  decision: "auto" | "confirmed",
  actor: Actor,
  kind: MatchKind,
  existing: MatchRow | undefined,
  deps: BankDeps,
  audit: Record<string, unknown> = {}
): Promise<MatchRow> {
  const nowIso = deps.now().toISOString();
  // The snapshot of the invoice as it is right now; recorded in the event always,
  // on the match only the first time (a re-confirm keeps the original snapshot).
  const current = {
    prevInvoiceStatus: inv.status,
    prevPaidAmount: fromMinor(inv.paidMinor),
    prevPaidAt: inv.paidAt,
    prevPaymentMethod: inv.paymentMethod,
  };
  const priorDecision = existing?.decision;
  const keepFirst = existing?.prevInvoiceStatus != null;
  const patch = {
    decision,
    decidedByUserId: actor.type === "user" ? actor.userId : null,
    decidedAt: nowIso,
    appliedAmount: fromMinor(appliedMinor),
    appliedCurrency: inv.currency,
    kind,
    ...(keepFirst ? {} : current),
    undoneAt: null,
    undoneByUserId: null,
  };
  let match: MatchRow;
  if (existing) {
    const ok = await deps.repo.updateMatchGuarded(userId, existing.id, ["pending", "undone", "rejected"], patch);
    if (!ok) throw new BankError("conflict", 409, "already decided");
    match = { ...existing, ...patch };
  } else {
    match = emptyMatch(deps, userId, tx.id, inv.id, { ...patch, ...current, reasons: JSON.stringify(["manual"]) });
    if (decision === "auto") {
      match.confidence = "exact";
      match.score = 85;
      match.reasons = JSON.stringify(["amount_equal", "invoice_number_in_remittance"]);
    }
    await deps.repo.insertMatch(match);
  }

  try {
    const ok = await deps.markPaid(userId, inv.id, { paidAmountMinor: appliedMinor, paidAt: paidDate(tx) });
    if (!ok) throw new Error("invoice not found");
  } catch {
    throw new BankError("payment_failed", 500);
  }

  await logEvent(userId, deps, {
    transactionId: tx.id,
    action: decision === "auto" ? "auto_confirmed" : "confirmed",
    actor,
    matchId: match.id,
    invoiceId: inv.id,
    detail: {
      appliedAmount: patch.appliedAmount,
      currency: inv.currency,
      kind,
      paidAt: paidDate(tx),
      reconfirm: priorDecision === "undone" || priorDecision === "rejected",
      invoiceBefore: current,
      ...audit,
    },
  });
  return match;
}

async function loadOwnTx(userId: string, id: string, deps: BankDeps): Promise<TxRow> {
  const tx = await deps.repo.getTransaction(userId, id);
  if (!tx) throw new BankError("not_found", 404);
  return tx;
}

/** A failed (rolled back) attempt leaves a trace OUTSIDE the rolled-back transaction. */
async function logFailure(
  userId: string,
  deps: BankDeps,
  action: "payment_failed" | "undo_failed",
  transactionId: string,
  actor: Actor,
  e: unknown,
  extra: Record<string, unknown> = {}
) {
  if (!(e instanceof BankError)) return;
  try {
    await logEvent(userId, deps, { transactionId, action, actor, detail: { code: e.code, message: e.message, ...extra } });
  } catch {
    /* the original error is what the caller must see */
  }
}

export async function confirmAllocations(
  userId: string,
  transactionId: string,
  allocations: { invoiceId: string; amountMinor: number }[],
  actor: Actor,
  deps: BankDeps
): Promise<{ transaction: TxRow; matches: MatchRow[] }> {
  try {
    return await deps.transaction(async (d) => {
      // 1. Claim the transfer. Two parallel confirms cannot both pass this.
      if (!(await d.repo.claimTransactionStatus(userId, transactionId, ["needs_review", "unmatched"], "confirmed"))) {
        await loadOwnTx(userId, transactionId, d); // 404 when it is not ours / does not exist
        throw new BankError("conflict", 409, "already decided");
      }
      const tx = await loadOwnTx(userId, transactionId, d);
      const total = txMinor(tx);
      if (total <= 0) throw new BankError("invalid", 422, "not a credit");
      const sum = allocations.reduce((a, x) => a + x.amountMinor, 0);
      if (sum > total) throw new BankError("invalid", 422, "allocations exceed the transaction amount");

      // 2. Lock the invoices and judge them as they are NOW.
      const locked = await d.lockInvoices(
        userId,
        allocations.map((a) => a.invoiceId)
      );
      const resolved = allocations.map((a) => {
        const inv = locked.find((i) => i.id === a.invoiceId);
        if (!inv || !isOpen(inv)) throw new BankError("invalid", 422, "invoice is not open");
        if (inv.currency !== tx.currency) throw new BankError("invalid", 422, "currency mismatch");
        if (a.amountMinor > outstandingMinor(inv)) throw new BankError("invalid", 422, "allocation exceeds the outstanding amount");
        return { inv, amountMinor: a.amountMinor };
      });

      // 3. Apply. Any failure throws and the whole transaction rolls back.
      const existing = await d.repo.listMatches(userId, { transactionId });
      const done: MatchRow[] = [];
      for (const r of resolved) {
        const kind: MatchKind =
          resolved.length > 1
            ? "split"
            : r.amountMinor < outstandingMinor(r.inv)
              ? "partial"
              : total > r.amountMinor
                ? "overpayment"
                : "full";
        done.push(
          await applyMatch(userId, tx, r.inv, r.amountMinor, "confirmed", actor, kind, existing.find((m) => m.invoiceId === r.inv.id), d)
        );
      }
      const unallocated = total - sum;
      await d.repo.updateTransaction(userId, tx.id, {
        unallocatedAmount: unallocated > 0 ? fromMinor(unallocated) : null,
        hint: null,
      });
      return { transaction: (await d.repo.getTransaction(userId, tx.id))!, matches: done };
    });
  } catch (e) {
    if (e instanceof BankError && e.code === "payment_failed") await logFailure(userId, deps, "payment_failed", transactionId, actor, e);
    throw e;
  }
}

async function settleStatus(userId: string, txId: string, deps: BankDeps) {
  const pending = (await deps.repo.listMatches(userId, { transactionId: txId })).some((m) => m.decision === "pending");
  const status = pending ? "needs_review" : "unmatched";
  await deps.repo.updateTransaction(userId, txId, { status });
  return status;
}

export async function rejectCandidate(
  userId: string,
  transactionId: string,
  invoiceId: string,
  actor: Actor,
  deps: BankDeps
): Promise<TxRow> {
  const tx = await loadOwnTx(userId, transactionId, deps);
  // The invoice must be one of THIS account's; unknown and foreign ids look identical.
  const invoices = await deps.loadInvoices(userId);
  if (!invoices.some((i) => i.id === invoiceId)) throw new BankError("not_found", 404);
  if (tx.status !== "needs_review" && tx.status !== "unmatched") throw new BankError("conflict", 409);
  const existing = (await deps.repo.listMatches(userId, { transactionId })).find((m) => m.invoiceId === invoiceId);
  const nowIso = deps.now().toISOString();
  const decidedBy = actor.type === "user" ? actor.userId : null;
  let matchId: string;
  if (existing) {
    const ok = await deps.repo.updateMatchGuarded(userId, existing.id, ["pending"], {
      decision: "rejected",
      decidedByUserId: decidedBy,
      decidedAt: nowIso,
    });
    if (!ok) throw new BankError("conflict", 409);
    matchId = existing.id;
  } else {
    const row = emptyMatch(deps, userId, transactionId, invoiceId, {
      decision: "rejected",
      decidedByUserId: decidedBy,
      decidedAt: nowIso,
    });
    await deps.repo.insertMatch(row);
    matchId = row.id;
  }
  await settleStatus(userId, transactionId, deps);
  await logEvent(userId, deps, { transactionId, action: "rejected", actor, matchId, invoiceId });
  return (await deps.repo.getTransaction(userId, transactionId))!;
}

export async function ignoreTransaction(
  userId: string,
  transactionId: string,
  actor: Actor,
  deps: BankDeps,
  reason?: string
): Promise<TxRow> {
  await loadOwnTx(userId, transactionId, deps);
  const claimed = await deps.repo.claimTransactionStatus(userId, transactionId, ["needs_review", "unmatched"], "ignored");
  if (!claimed) throw new BankError("conflict", 409);
  await deps.repo.updateTransaction(userId, transactionId, {
    ignoreReason: "user",
    ignoredAt: deps.now().toISOString(),
    ignoredByUserId: actor.type === "user" ? actor.userId : null,
  });
  await logEvent(userId, deps, { transactionId, action: "ignored", actor, detail: reason ? { reason } : undefined });
  return (await deps.repo.getTransaction(userId, transactionId))!;
}

export async function restoreTransaction(userId: string, transactionId: string, actor: Actor, deps: BankDeps): Promise<TxRow> {
  const tx = await loadOwnTx(userId, transactionId, deps);
  if (tx.status !== "ignored" || tx.ignoreReason !== "user") throw new BankError("conflict", 409);
  await deps.repo.updateTransaction(userId, tx.id, { ignoreReason: null, ignoredAt: null, ignoredByUserId: null });
  await settleStatus(userId, tx.id, deps);
  await logEvent(userId, deps, { transactionId, action: "restored", actor });
  return (await deps.repo.getTransaction(userId, tx.id))!;
}

export async function undoMatch(
  userId: string,
  matchId: string,
  actor: Actor,
  deps: BankDeps
): Promise<{ transaction: TxRow; invoice: BankInvoice | null }> {
  let txIdForLog = "";
  try {
    return await deps.transaction(async (d) => {
      const match = await d.repo.getMatch(userId, matchId);
      if (!match) throw new BankError("not_found", 404);
      txIdForLog = match.transactionId;
      if (match.decision !== "confirmed" && match.decision !== "auto") throw new BankError("conflict", 409);
      const nowIso = d.now().toISOString();

      // Guarded flip first: a second undo (or a racing one) gets zero rows.
      const ok = await d.repo.updateMatchGuarded(userId, matchId, [match.decision], {
        decision: "undone",
        undoneAt: nowIso,
        undoneByUserId: actor.type === "user" ? actor.userId : null,
      });
      if (!ok) throw new BankError("conflict", 409);

      // Lock the invoice, then reverse against its CURRENT state.
      await d.lockInvoices(userId, [match.invoiceId]);
      const amountMinor = toMinor(match.appliedAmount ?? "0") ?? 0;
      const restore =
        match.prevInvoiceStatus != null && match.prevPaidAmount != null
          ? {
              status: match.prevInvoiceStatus,
              paidAmountMinor: toMinor(match.prevPaidAmount) ?? 0,
              paidAt: match.prevPaidAt,
              paymentMethod: match.prevPaymentMethod,
            }
          : undefined;
      let outcome;
      try {
        outcome = await d.reversePayment(userId, match.invoiceId, { amountMinor, restore });
      } catch {
        outcome = { ok: false as const, reason: "not_found" as const };
      }
      if (!outcome.ok) throw new BankError("invoice_changed", 409, outcome.reason);

      // Recompute the transaction from its remaining active matches.
      const tx = await loadOwnTx(userId, match.transactionId, d);
      const active = (await d.repo.listMatches(userId, { transactionId: tx.id })).filter(
        (m) => m.decision === "auto" || m.decision === "confirmed"
      );
      if (active.length === 0) {
        await d.repo.claimTransactionStatus(userId, tx.id, ["confirmed", "auto_confirmed"], "needs_review");
        await d.repo.updateTransaction(userId, tx.id, { unallocatedAmount: null });
      } else {
        const applied = active.reduce((a, m) => a + (toMinor(m.appliedAmount ?? "0") ?? 0), 0);
        const left = txMinor(tx) - applied;
        await d.repo.updateTransaction(userId, tx.id, { unallocatedAmount: left > 0 ? fromMinor(left) : null });
      }
      await logEvent(userId, d, {
        transactionId: tx.id,
        action: "undone",
        actor,
        matchId,
        invoiceId: match.invoiceId,
        detail: { amount: fromMinor(amountMinor), wasAuto: match.decision === "auto" },
      });
      // Read inside the transaction: loadInvoices would not see our uncommitted reversal.
      const invoice = (await d.lockInvoices(userId, [match.invoiceId]))[0] ?? null;
      return { transaction: (await d.repo.getTransaction(userId, tx.id))!, invoice };
    });
  } catch (e) {
    if (e instanceof BankError && e.code === "invoice_changed" && txIdForLog) {
      await logFailure(userId, deps, "undo_failed", txIdForLog, actor, e, { matchId });
    }
    throw e;
  }
}

// ---------------------------------------------------------------- reads

export async function getTransactionDetail(userId: string, transactionId: string, deps: BankDeps) {
  const transaction = await loadOwnTx(userId, transactionId, deps);
  const [matches, invoices, events] = await Promise.all([
    deps.repo.listMatches(userId, { transactionId }),
    deps.loadInvoices(userId),
    deps.repo.listEvents(userId, transactionId),
  ]);
  const candidates = matches
    .map((m) => {
      const inv = invoices.find((i) => i.id === m.invoiceId);
      if (!inv) return null;
      return {
        matchId: m.id,
        invoice: {
          id: inv.id,
          number: inv.invoiceNumber,
          clientName: inv.clientName,
          total: fromMinor(inv.totalMinor),
          outstanding: fromMinor(outstandingMinor(inv)),
          dueDate: inv.dueDate,
          currency: inv.currency,
        },
        score: m.score,
        confidence: m.confidence,
        reasons: m.reasons ? (JSON.parse(m.reasons) as string[]) : [],
        decision: m.decision,
        kind: m.kind,
      };
    })
    .filter((c): c is NonNullable<typeof c> => c !== null)
    .sort((a, b) => b.score - a.score || a.invoice.id.localeCompare(b.invoice.id))
    .slice(0, MAX_CANDIDATES);

  // Why this needs a human (codes; the UI maps them to copy).
  const whyReview: string[] = [];
  const top = candidates[0];
  if (transaction.status === "needs_review" && top) {
    if (top.reasons.includes("invoice_number_similar")) whyReview.push("invoiceNumberTypo");
    else if (!top.reasons.includes("invoice_number_in_remittance")) whyReview.push("noInvoiceNumber");
    const diff = txMinor(transaction) - toMinor(top.invoice.outstanding)!;
    if (diff < 0) whyReview.push("less");
    if (diff > 0) whyReview.push("more");
    if (candidates.filter((c) => c.reasons.includes("amount_equal") && !c.reasons.includes("invoice_number_in_remittance")).length > 1) {
      whyReview.push("sameAmountSeveralInvoices");
    }
    if (candidates.filter((c) => c.reasons.includes("invoice_number_in_remittance")).length > 1) whyReview.push("severalInvoiceNumbers");
  }
  // Hints only describe an UNMATCHED transfer, and the other-currency one only
  // while the cited invoice is still open - otherwise it would invite a second payment.
  const hintInvoices =
    transaction.status === "unmatched" && transaction.hint === "referencesOtherCurrency"
      ? invoices
          .filter(
            (i) =>
              isOpen(i) &&
              i.currency !== transaction.currency &&
              remittanceContainsInvoiceNumber(remittanceOf(transaction), i.invoiceNumber)
          )
          .map((i) => ({ id: i.id, number: i.invoiceNumber, currency: i.currency, outstanding: fromMinor(outstandingMinor(i)) }))
      : [];
  const staleHint =
    transaction.status !== "unmatched" || (transaction.hint === "referencesOtherCurrency" && hintInvoices.length === 0);
  return { transaction: staleHint ? { ...transaction, hint: null } : transaction, candidates, whyReview, events, hintInvoices };
}

export async function listTransactionsPage(
  userId: string,
  q: { status?: TxRow["status"]; importId?: string; cursor?: string; limit: number },
  deps: BankDeps
) {
  const offset = q.cursor ? Math.max(0, Number.parseInt(q.cursor, 10) || 0) : 0;
  const rows = await deps.repo.listTransactions(userId, {
    statuses: q.status ? [q.status] : undefined,
    importId: q.importId,
    offset,
    limit: q.limit + 1,
  });
  const page = rows.slice(0, q.limit);
  return {
    transactions: page,
    nextCursor: rows.length > q.limit ? String(offset + q.limit) : null,
    counts: await deps.repo.countByStatus(userId),
  };
}

export async function bankSummary(userId: string, deps: BankDeps) {
  const [counts, imports] = await Promise.all([deps.repo.countByStatus(userId), deps.repo.listImports(userId)]);
  return { needsReview: counts.needs_review ?? 0, latestImportAt: imports[0]?.createdAt ?? null };
}
