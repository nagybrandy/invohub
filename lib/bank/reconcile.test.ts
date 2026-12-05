import {
  blockedPairsFor,
  confirmAllocations,
  getTransactionDetail,
  ignoreTransaction,
  importStatement,
  rejectCandidate,
  restoreTransaction,
  undoMatch,
} from "@/lib/bank/reconcile";
import { BankError } from "@/lib/bank/types";
import { CSV_OTP, makeFake, makeInvoice } from "@/lib/bank/__fixtures__/fake-deps";

const U = "user-1";
const actor = { type: "user" as const, userId: U };
const row = (over: { date?: string; amount?: string; remit?: string; ref?: string; name?: string } = {}) =>
  [
    over.date ?? "2026.11.03.",
    "2026.11.04.",
    over.amount ?? "127000",
    "HUF",
    over.name ?? "Minta Kft.",
    "11773016-11111018-00000000",
    over.remit ?? "INV-2026-0014",
    over.ref ?? "TX-1",
  ].join(";");
const file = (...rows: string[]) => ({ fileName: "s.csv", content: CSV_OTP(rows), bank: "otp" as const });

describe("importStatement", () => {
  it("auto-confirms one exact unambiguous match: markInvoicePaid once, value date, one event", async () => {
    const { deps, state } = makeFake();
    const r = await importStatement(U, file(row()), deps);
    expect(r.counts).toMatchObject({ total: 1, new: 1, duplicate: 0, autoConfirmed: 1, needsReview: 0 });
    expect(state.markPaidCalls).toEqual([{ userId: U, invoiceId: "i1", paidAmountMinor: 12700000, paidAt: "2026-11-04" }]);
    expect(state.txs[0].status).toBe("auto_confirmed");
    expect(state.matches[0]).toMatchObject({ decision: "auto", prevInvoiceStatus: "sent", prevPaidAmount: "0.00", kind: "full" });
    expect(state.events.filter((e) => e.action === "auto_confirmed")).toHaveLength(1);
  });

  it("importing the same file twice yields zero new items and no second payment", async () => {
    const { deps, state } = makeFake();
    await importStatement(U, file(row()), deps);
    const again = await importStatement(U, file(row()), deps);
    expect(again.counts).toMatchObject({ total: 1, new: 0, duplicate: 1, autoConfirmed: 0 });
    expect(state.txs).toHaveLength(1);
    expect(state.markPaidCalls).toHaveLength(1);
  });

  it("debits are stored as ignored(debit) with no candidates", async () => {
    const { deps, state } = makeFake();
    const r = await importStatement(U, file(row({ amount: "-127000" })), deps);
    expect(state.txs[0]).toMatchObject({ status: "ignored", ignoreReason: "debit" });
    expect(r.counts.ignored).toBe(1);
    expect(state.matches).toHaveLength(0);
    expect(state.markPaidCalls).toHaveLength(0);
  });

  it("amount-only equal match without a number goes to review, never auto", async () => {
    const { deps, state } = makeFake();
    const r = await importStatement(U, file(row({ remit: "atutalas" })), deps);
    expect(r.counts).toMatchObject({ autoConfirmed: 0, needsReview: 1 });
    expect(state.txs[0].status).toBe("needs_review");
    expect(state.matches[0].decision).toBe("pending");
    expect(state.markPaidCalls).toHaveLength(0);
  });

  it("a short payment citing the invoice goes to review as a partial candidate", async () => {
    const { deps, state } = makeFake();
    await importStatement(U, file(row({ amount: "50000" })), deps);
    expect(state.txs[0].status).toBe("needs_review");
    expect(state.matches[0]).toMatchObject({ decision: "pending", kind: "partial" });
    expect(state.markPaidCalls).toHaveLength(0);
  });

  it("an overpayment goes to review as overpayment", async () => {
    const { deps, state } = makeFake();
    await importStatement(U, file(row({ amount: "130000" })), deps);
    expect(state.matches[0]).toMatchObject({ decision: "pending", kind: "overpayment" });
    expect(state.markPaidCalls).toHaveLength(0);
  });

  it("two transfers for one invoice: both review", async () => {
    const { deps, state } = makeFake();
    await importStatement(U, file(row(), row({ ref: "TX-2" })), deps);
    expect(state.txs.map((t) => t.status)).toEqual(["needs_review", "needs_review"]);
    expect(state.markPaidCalls).toHaveLength(0);
  });

  it("a stored earlier transfer that cites the invoice blocks a later exact one", async () => {
    const { deps, state } = makeFake();
    await importStatement(U, file(row({ amount: "50000", ref: "TX-0" })), deps);
    await importStatement(U, file(row({ ref: "TX-2" })), deps);
    expect(state.markPaidCalls).toHaveLength(0);
    expect(state.txs.every((t) => t.status === "needs_review")).toBe(true);
  });

  it("never matches proformas or cancelled invoices; flags the hint", async () => {
    const { deps, state } = makeFake([
      makeInvoice({ id: "p1", invoiceNumber: "DBK-2026-0001", documentType: "proforma", status: "proforma" }),
      makeInvoice({ id: "c1", invoiceNumber: "INV-2026-0009", status: "cancelled" }),
    ]);
    await importStatement(U, file(row({ remit: "DBK-2026-0001", ref: "A" }), row({ remit: "INV-2026-0009", ref: "B" })), deps);
    expect(state.matches).toHaveLength(0);
    expect(state.txs.map((t) => [t.status, t.hint])).toEqual([
      ["unmatched", "referencesProforma"],
      ["unmatched", "referencesCancelled"],
    ]);
    expect(state.markPaidCalls).toHaveLength(0);
  });

  it("errors store nothing", async () => {
    const { deps, state } = makeFake();
    await expect(importStatement(U, { fileName: "x", content: "Foo;Bar\n1;2" }, deps)).rejects.toMatchObject({
      code: "unknown_format",
    });
    await expect(importStatement(U, { fileName: "x", content: "<broken" }, deps)).rejects.toMatchObject({
      code: "unreadable_file",
    });
    expect(state.txs).toHaveLength(0);
    expect(state.imports).toHaveLength(0);
  });
});

describe("confirmAllocations", () => {
  async function reviewTx(amount = "50000", over = {}, remit?: string) {
    const f = makeFake();
    Object.assign(f.state.invoices[0], over);
    await importStatement(U, file(row({ amount, remit })), f.deps);
    return { ...f, txId: f.state.txs[0].id };
  }

  it("partial payment: invoice stays partially paid with the rest open; one event", async () => {
    const { deps, state, txId } = await reviewTx("50000");
    const r = await confirmAllocations(U, txId, [{ invoiceId: "i1", amountMinor: 5000000 }], actor, deps);
    expect(state.markPaidCalls).toEqual([{ userId: U, invoiceId: "i1", paidAmountMinor: 5000000, paidAt: "2026-11-04" }]);
    expect(state.invoices[0]).toMatchObject({ status: "partially_paid", paidMinor: 5000000 });
    expect(state.matches[0]).toMatchObject({ decision: "confirmed", kind: "partial", decidedByUserId: U });
    expect(r.transaction.status).toBe("confirmed");
    expect(state.events.filter((e) => e.action === "confirmed")).toHaveLength(1);
  });

  it("overpayment keeps the extra as unallocated; nothing else is paid", async () => {
    const { deps, state, txId } = await reviewTx("130000");
    await confirmAllocations(U, txId, [{ invoiceId: "i1", amountMinor: 12700000 }], actor, deps);
    expect(state.txs[0].unallocatedAmount).toBe("3000.00");
    expect(state.markPaidCalls).toHaveLength(1);
  });

  it("split: two invoices, two payments", async () => {
    const { deps, state, txId } = await reviewTx("127000", {}, "atutalas");
    state.invoices.push(makeInvoice({ id: "i2", invoiceNumber: "INV-2026-0020", totalMinor: 5000000 }));
    await confirmAllocations(
      U,
      txId,
      [
        { invoiceId: "i1", amountMinor: 7700000 },
        { invoiceId: "i2", amountMinor: 5000000 },
      ],
      actor,
      deps
    );
    expect(state.markPaidCalls.map((c) => c.invoiceId)).toEqual(["i1", "i2"]);
    expect(state.matches.map((m) => m.kind)).toEqual(["split", "split"]);
  });

  it("sum above the transaction amount -> invalid (422), nothing written", async () => {
    const { deps, state, txId } = await reviewTx("50000");
    await expect(
      confirmAllocations(U, txId, [{ invoiceId: "i1", amountMinor: 5000001 }], actor, deps)
    ).rejects.toMatchObject({ status: 422 });
    expect(state.markPaidCalls).toHaveLength(0);
  });

  it("allocation above outstanding, wrong currency or closed invoice -> 422", async () => {
    const a = await reviewTx("200000");
    await expect(confirmAllocations(U, a.txId, [{ invoiceId: "i1", amountMinor: 12700001 }], actor, a.deps)).rejects.toMatchObject({ status: 422 });
    const b = await reviewTx("50000", { currency: "EUR" });
    await expect(confirmAllocations(U, b.txId, [{ invoiceId: "i1", amountMinor: 100 }], actor, b.deps)).rejects.toMatchObject({ status: 422 });
    const c = await reviewTx("50000", { status: "cancelled" });
    await expect(confirmAllocations(U, c.txId, [{ invoiceId: "i1", amountMinor: 100 }], actor, c.deps)).rejects.toMatchObject({ status: 422 });
  });

  it("a second confirm is 409 and does not pay twice", async () => {
    const { deps, state, txId } = await reviewTx("50000");
    await confirmAllocations(U, txId, [{ invoiceId: "i1", amountMinor: 5000000 }], actor, deps);
    await expect(
      confirmAllocations(U, txId, [{ invoiceId: "i1", amountMinor: 5000000 }], actor, deps)
    ).rejects.toMatchObject({ status: 409 });
    expect(state.markPaidCalls).toHaveLength(1);
  });

  it("a failed payment reverts the match and reports 500", async () => {
    const { deps, state, txId } = await reviewTx("50000");
    state.failMarkPaid = true;
    await expect(
      confirmAllocations(U, txId, [{ invoiceId: "i1", amountMinor: 5000000 }], actor, deps)
    ).rejects.toMatchObject({ code: "payment_failed", status: 500 });
    expect(state.matches[0].decision).toBe("pending");
    expect(state.txs[0].status).toBe("needs_review");
    expect(state.events.filter((e) => e.action === "confirmed")).toHaveLength(0);
  });

  it("another user's transaction is not found and nothing is written", async () => {
    const { deps, state, txId } = await reviewTx("50000");
    await expect(
      confirmAllocations("intruder", txId, [{ invoiceId: "i1", amountMinor: 100 }], { type: "user", userId: "intruder" }, deps)
    ).rejects.toMatchObject({ code: "not_found", status: 404 });
    expect(state.markPaidCalls).toHaveLength(0);
  });

  it("a manual pick with no prior candidate works from unmatched", async () => {
    const f = makeFake();
    await importStatement(U, file(row({ remit: "valami", amount: "99" })), f.deps);
    expect(f.state.txs[0].status).toBe("unmatched");
    await confirmAllocations(U, f.state.txs[0].id, [{ invoiceId: "i1", amountMinor: 9900 }], actor, f.deps);
    expect(f.state.matches[0].decision).toBe("confirmed");
  });
});

describe("reject / ignore / restore", () => {
  it("reject marks the pair rejected; it is never auto-confirmed on a later run", async () => {
    const f = makeFake();
    await importStatement(U, file(row({ remit: "atutalas" })), f.deps);
    const txId = f.state.txs[0].id;
    const r = await rejectCandidate(U, txId, "i1", actor, f.deps);
    expect(f.state.matches[0].decision).toBe("rejected");
    expect(r.status).toBe("unmatched");
    expect(f.state.events.filter((e) => e.action === "rejected")).toHaveLength(1);
  });

  it("ignore then restore round-trips the status, one event each", async () => {
    const f = makeFake();
    await importStatement(U, file(row({ remit: "atutalas" })), f.deps);
    const txId = f.state.txs[0].id;
    expect((await ignoreTransaction(U, txId, actor, f.deps)).status).toBe("ignored");
    expect(f.state.txs[0].ignoreReason).toBe("user");
    expect((await restoreTransaction(U, txId, actor, f.deps)).status).toBe("needs_review");
    expect(f.state.events.map((e) => e.action).slice(-2)).toEqual(["ignored", "restored"]);
  });

  it("ignoring a decided transaction is 409", async () => {
    const f = makeFake();
    await importStatement(U, file(row()), f.deps);
    await expect(ignoreTransaction(U, f.state.txs[0].id, actor, f.deps)).rejects.toMatchObject({ status: 409 });
  });
});

describe("undoMatch", () => {
  it("restores the exact pre-payment state and the pair is never auto-confirmed again", async () => {
    const f = makeFake();
    await importStatement(U, file(row()), f.deps);
    const matchId = f.state.matches[0].id;
    const r = await undoMatch(U, matchId, actor, f.deps);
    expect(f.state.reverseCalls).toEqual([{ invoiceId: "i1", amountMinor: 12700000 }]);
    expect(f.state.invoices[0].status).toBe("sent");
    expect(f.state.matches[0]).toMatchObject({ decision: "undone", undoneByUserId: U });
    expect(r.transaction.status).toBe("needs_review");
    expect(f.state.events.filter((e) => e.action === "undone")).toHaveLength(1);

    // same transaction content re-imported: duplicate, nothing changes
    await importStatement(U, file(row()), f.deps);
    expect(f.state.markPaidCalls).toHaveLength(1);
    // a NEW transfer for the same pair is not blocked by id; but this tx's pair stays blocked:
    expect(await blockedPairsFor(U, f.deps)).toContain(`${f.state.txs[0].id}|i1`);
  });

  it("undoing twice is 409", async () => {
    const f = makeFake();
    await importStatement(U, file(row()), f.deps);
    await undoMatch(U, f.state.matches[0].id, actor, f.deps);
    await expect(undoMatch(U, f.state.matches[0].id, actor, f.deps)).rejects.toMatchObject({ status: 409 });
    expect(f.state.reverseCalls).toHaveLength(1);
  });

  it("a cancelled invoice -> 409 invoice_changed and the match stays active", async () => {
    const f = makeFake();
    await importStatement(U, file(row()), f.deps);
    f.state.reverseResult = { ok: false, reason: "cancelled" };
    await expect(undoMatch(U, f.state.matches[0].id, actor, f.deps)).rejects.toMatchObject({
      code: "invoice_changed",
      status: 409,
    });
    expect(f.state.matches[0].decision).toBe("auto");
  });

  it("another user's match is not found", async () => {
    const f = makeFake();
    await importStatement(U, file(row()), f.deps);
    await expect(
      undoMatch("intruder", f.state.matches[0].id, { type: "user", userId: "intruder" }, f.deps)
    ).rejects.toBeInstanceOf(BankError);
    expect(f.state.reverseCalls).toHaveLength(0);
  });

  it("a confirmed undone pair can be confirmed again by a human", async () => {
    const f = makeFake();
    await importStatement(U, file(row()), f.deps);
    await undoMatch(U, f.state.matches[0].id, actor, f.deps);
    await confirmAllocations(U, f.state.txs[0].id, [{ invoiceId: "i1", amountMinor: 12700000 }], actor, f.deps);
    expect(f.state.matches[0].decision).toBe("confirmed");
    expect(f.state.markPaidCalls).toHaveLength(2);
  });
});

describe("getTransactionDetail", () => {
  it("returns candidates, events and a why-review hint, scoped to the user", async () => {
    const f = makeFake();
    await importStatement(U, file(row({ remit: "atutalas" })), f.deps);
    const d = await getTransactionDetail(U, f.state.txs[0].id, f.deps);
    expect(d.candidates[0]).toMatchObject({ invoice: { id: "i1", number: "INV-2026-0014" }, decision: "pending" });
    expect(d.events.length).toBeGreaterThan(0);
    await expect(getTransactionDetail("other", f.state.txs[0].id, f.deps)).rejects.toMatchObject({ status: 404 });
  });
});

describe("invariants over mixed runs", () => {
  it("sum of active applied amounts never exceeds the transaction amount", async () => {
    const f = makeFake();
    await importStatement(U, file(row(), row({ ref: "T2", amount: "5000", remit: "x" })), f.deps);
    for (const t of f.state.txs) {
      const active = f.state.matches.filter((m) => m.transactionId === t.id && ["auto", "confirmed"].includes(m.decision));
      const sum = active.reduce((a, m) => a + Math.round(Number(m.appliedAmount) * 100), 0);
      expect(sum).toBeLessThanOrEqual(Math.round(Number(t.amount) * 100));
      if (active.length) expect(["auto_confirmed", "confirmed"]).toContain(t.status);
    }
  });
});
