// In-memory BankDeps for unit tests. No DB, no network.
import type {
  BankDeps,
  BankInvoice,
  EventRow,
  ImportRow,
  MatchRow,
  TxRow,
} from "@/lib/bank/types";

export function makeInvoice(over: Partial<BankInvoice> = {}): BankInvoice {
  return {
    id: "i1",
    invoiceNumber: "INV-2026-0014",
    clientName: "Minta Kft.",
    documentType: "invoice",
    status: "sent",
    currency: "HUF",
    issueDate: "2026-10-01",
    dueDate: "2026-10-31",
    totalMinor: 12700000,
    paidMinor: 0,
    paidAt: null,
    paymentMethod: null,
    ...over,
  };
}

export function makeFake(invoices: BankInvoice[] = [makeInvoice()]) {
  const state = {
    imports: [] as ImportRow[],
    txs: [] as TxRow[],
    matches: [] as MatchRow[],
    events: [] as EventRow[],
    invoices,
    markPaidCalls: [] as { userId: string; invoiceId: string; paidAmountMinor: number; paidAt: string }[],
    reverseCalls: [] as { invoiceId: string; amountMinor: number }[],
    failMarkPaid: false,
    reverseResult: { ok: true } as { ok: true } | { ok: false; reason: "not_found" | "cancelled" | "paid_amount_too_low" },
  };
  let n = 0;
  let chain: Promise<void> = Promise.resolve();
  const own = <T extends { userId: string }>(rows: T[], userId: string) => rows.filter((r) => r.userId === userId);

  const deps: BankDeps = {
    repo: {
      async insertImport(row) {
        state.imports.push(row);
      },
      async updateImport(userId, id, counts) {
        const r = state.imports.find((x) => x.id === id && x.userId === userId);
        if (r) Object.assign(r, counts);
      },
      async insertTransactions(rows) {
        const inserted: string[] = [];
        for (const row of rows) {
          const dup = state.txs.some(
            (t) => t.userId === row.userId && t.ownAccount === row.ownAccount && t.dedupeKey === row.dedupeKey
          );
          if (dup) continue;
          state.txs.push({ ...row });
          inserted.push(row.id);
        }
        return inserted;
      },
      async getTransaction(userId, id) {
        return own(state.txs, userId).find((t) => t.id === id) ?? null;
      },
      async listTransactions(userId, filter) {
        return own(state.txs, userId).filter(
          (t) =>
            (!filter?.statuses || filter.statuses.includes(t.status)) &&
            (!filter?.ids || filter.ids.includes(t.id)) &&
            (!filter?.importId || t.importId === filter.importId)
        ).slice(filter?.offset ?? 0, filter?.limit ? (filter.offset ?? 0) + filter.limit : undefined);
      },
      async countByStatus(userId) {
        const out: Record<string, number> = {};
        for (const t of own(state.txs, userId)) out[t.status] = (out[t.status] ?? 0) + 1;
        return out;
      },
      async listImports(userId) {
        return own(state.imports, userId).map((i) => ({ ...i, createdAt: "2026-12-05T10:00:00.000Z" }));
      },
      async claimTransactionStatus(userId, id, from, to) {
        const t = state.txs.find((x) => x.id === id && x.userId === userId);
        if (!t || !from.includes(t.status)) return false;
        t.status = to;
        return true;
      },
      async updateTransaction(userId, id, patch) {
        const t = state.txs.find((x) => x.id === id && x.userId === userId);
        if (t) Object.assign(t, patch);
      },
      async listMatches(userId, filter) {
        return own(state.matches, userId).filter((m) => !filter?.transactionId || m.transactionId === filter.transactionId);
      },
      async getMatch(userId, id) {
        return own(state.matches, userId).find((m) => m.id === id) ?? null;
      },
      async insertMatch(row) {
        if (state.matches.some((m) => m.transactionId === row.transactionId && m.invoiceId === row.invoiceId)) {
          throw new Error("unique violation");
        }
        state.matches.push({ ...row });
      },
      async updateMatchGuarded(userId, id, from, patch) {
        const m = state.matches.find((x) => x.id === id && x.userId === userId);
        if (!m || !from.includes(m.decision)) return false;
        Object.assign(m, patch);
        return true;
      },
      async insertEvent(row) {
        state.events.push(row);
      },
      async listEvents(userId, transactionId) {
        return own(state.events, userId).filter((e) => e.transactionId === transactionId);
      },
    },
    async loadInvoices() {
      return state.invoices.map((i) => ({ ...i }));
    },
    async markPaid(userId, invoiceId, input) {
      state.markPaidCalls.push({ userId, invoiceId, ...input });
      if (state.failMarkPaid) throw new Error("boom");
      const inv = state.invoices.find((i) => i.id === invoiceId);
      if (!inv) return false;
      inv.paidMinor += input.paidAmountMinor;
      inv.paidAt = input.paidAt;
      inv.status = inv.paidMinor >= inv.totalMinor ? "paid" : "partially_paid";
      return true;
    },
    async reversePayment(_userId, invoiceId, input) {
      state.reverseCalls.push({ invoiceId, amountMinor: input.amountMinor });
      if (!state.reverseResult.ok) return state.reverseResult;
      const inv = state.invoices.find((i) => i.id === invoiceId)!;
      inv.paidMinor = Math.max(0, inv.paidMinor - input.amountMinor);
      if (input.restore && input.restore.paidAmountMinor === inv.paidMinor) inv.status = input.restore.status;
      return { ok: true };
    },
    // Serialised like row locks would: transactions run one at a time, and a
    // throw restores the state from before it started (rollback).
    async transaction(fn) {
      const run = async () => {
        const snap = JSON.stringify({
          txs: state.txs,
          matches: state.matches,
          events: state.events,
          imports: state.imports,
          invoices: state.invoices,
        });
        try {
          return await fn(deps);
        } catch (e) {
          const back = JSON.parse(snap);
          state.txs.splice(0, state.txs.length, ...back.txs);
          state.matches.splice(0, state.matches.length, ...back.matches);
          state.events.splice(0, state.events.length, ...back.events);
          state.imports.splice(0, state.imports.length, ...back.imports);
          state.invoices.splice(0, state.invoices.length, ...back.invoices);
          throw e;
        }
      };
      const result = chain.then(run, run);
      chain = result.then(() => undefined, () => undefined);
      return result;
    },
    async lockInvoices(_userId, ids) {
      return state.invoices.filter((i) => ids.includes(i.id)).map((i) => ({ ...i }));
    },
    newId: () => `id${++n}`,
    now: () => new Date("2026-12-05T10:00:00Z"),
  };
  return { deps, state };
}

export const CSV_OTP = (rows: string[]) =>
  ["Könyvelés dátuma;Értéknap;Összeg;Devizanem;Partner neve;Partner számlaszáma;Közlemény;Tranzakció azonosító", ...rows].join("\n");
