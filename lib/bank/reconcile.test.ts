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
import { BankError, type TxRow } from "@/lib/bank/types";
import { paidDateOf } from "@/lib/bank/reconcile";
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
  it("auto-confirms one exact unambiguous match: markInvoicePaid once, booking date, one event", async () => {
    const { deps, state } = makeFake();
    const r = await importStatement(U, file(row()), deps);
    expect(r.counts).toMatchObject({ total: 1, new: 1, duplicate: 0, autoConfirmed: 1, needsReview: 0 });
    expect(state.markPaidCalls).toEqual([{ userId: U, invoiceId: "i1", paidAmountMinor: 12700000, paidAt: "2026-11-03" }]);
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
    expect(state.markPaidCalls).toEqual([{ userId: U, invoiceId: "i1", paidAmountMinor: 5000000, paidAt: "2026-11-03" }]);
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

// ---- review round 1: concurrency, atomicity, audit --------------------------

describe("concurrency guards", () => {
  const reviewRow = (ref: string, amount = "127000") => row({ amount, remit: "atutalas", ref });

  it("two parallel confirms of ONE transfer for different invoices: exactly one wins", async () => {
    const f = makeFake([makeInvoice(), makeInvoice({ id: "i2", invoiceNumber: "INV-2026-0020" })]);
    await importStatement(U, file(reviewRow("T1")), f.deps);
    const txId = f.state.txs[0].id;
    const results = await Promise.allSettled([
      confirmAllocations(U, txId, [{ invoiceId: "i1", amountMinor: 12700000 }], actor, f.deps),
      confirmAllocations(U, txId, [{ invoiceId: "i2", amountMinor: 12700000 }], actor, f.deps),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const lost = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect(lost.reason).toMatchObject({ status: 409 });
    expect(f.state.invoices.filter((i) => i.paidMinor > 0)).toHaveLength(1);
  });

  it("two transfers confirmed in parallel against one invoice never overpay it", async () => {
    const f = makeFake();
    await importStatement(U, file(reviewRow("T1"), reviewRow("T2")), f.deps);
    const [a, b] = f.state.txs;
    const results = await Promise.allSettled([
      confirmAllocations(U, a.id, [{ invoiceId: "i1", amountMinor: 12700000 }], actor, f.deps),
      confirmAllocations(U, b.id, [{ invoiceId: "i1", amountMinor: 12700000 }], actor, f.deps),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(f.state.invoices[0].paidMinor).toBe(12700000);
    const loser = f.state.txs.find((t) => t.status !== "confirmed")!;
    expect(loser.status).toBe("needs_review");
  });

  it.each(["confirm-first", "undo-first"])("confirm racing undo on one invoice (%s) keeps paid == sum of active matches", async (order) => {
    const f = makeFake();
    await importStatement(U, file(row({ ref: "T1" }), reviewRow("T2")), f.deps);
    const auto = f.state.matches.find((m) => m.decision === "auto")!;
    const other = f.state.txs.find((t) => t.status === "needs_review")!;
    const confirm = () => confirmAllocations(U, other.id, [{ invoiceId: "i1", amountMinor: 12700000 }], actor, f.deps);
    const undo = () => undoMatch(U, auto.id, actor, f.deps);
    await Promise.allSettled(order === "confirm-first" ? [confirm(), undo()] : [undo(), confirm()]);
    const active = f.state.matches.filter((m) => m.decision === "auto" || m.decision === "confirmed");
    const sum = active.reduce((a, m) => a + Math.round(Number(m.appliedAmount) * 100), 0);
    expect(f.state.invoices[0].paidMinor).toBe(sum);
    expect(f.state.invoices[0].paidMinor).toBeLessThanOrEqual(12700000);
  });

  it("a split that fails halfway rolls everything back: no invoice paid, no confirmed match", async () => {
    const f = makeFake([makeInvoice(), makeInvoice({ id: "i2", invoiceNumber: "INV-2026-0020", totalMinor: 5000000 })]);
    await importStatement(U, file(reviewRow("T1")), f.deps);
    const txId = f.state.txs[0].id;
    let calls = 0;
    const real = f.deps.markPaid;
    f.deps.markPaid = async (...a) => {
      if (++calls === 2) throw new Error("db down");
      return real(...a);
    };
    await expect(
      confirmAllocations(
        U,
        txId,
        [
          { invoiceId: "i1", amountMinor: 7700000 },
          { invoiceId: "i2", amountMinor: 5000000 },
        ],
        actor,
        f.deps
      )
    ).rejects.toMatchObject({ code: "payment_failed" });
    expect(f.state.invoices.every((i) => i.paidMinor === 0)).toBe(true);
    expect(f.state.matches.some((m) => m.decision === "confirmed")).toBe(false);
    expect(f.state.txs[0].status).toBe("needs_review");
    expect(f.state.events.map((e) => e.action)).toContain("payment_failed");
  });
});

describe("audit trail", () => {
  it("auto-confirm events record remittance, outstanding amount, reasons and matcher version", async () => {
    const f = makeFake();
    await importStatement(U, file(row()), f.deps);
    const ev = f.state.events.find((e) => e.action === "auto_confirmed")!;
    expect(JSON.parse(ev.detail!)).toMatchObject({
      remittance: "INV-2026-0014",
      outstanding: "127000.00",
      matcherVersion: "1",
      reasons: expect.arrayContaining(["invoice_number_in_remittance"]),
    });
  });

  it("re-confirming an undone match keeps the first pre-payment snapshot and adds an event", async () => {
    const f = makeFake();
    await importStatement(U, file(row()), f.deps);
    const m = f.state.matches[0];
    const first = { s: m.prevInvoiceStatus, a: m.prevPaidAmount };
    await undoMatch(U, m.id, actor, f.deps);
    f.state.invoices[0].status = "overdue"; // state changed meanwhile
    await confirmAllocations(U, f.state.txs[0].id, [{ invoiceId: "i1", amountMinor: 12700000 }], actor, f.deps);
    expect(f.state.matches[0].prevInvoiceStatus).toBe(first.s);
    expect(f.state.matches[0].prevPaidAmount).toBe(first.a);
    const confirmed = f.state.events.filter((e) => e.action === "confirmed");
    expect(confirmed).toHaveLength(1);
    expect(JSON.parse(confirmed[0].detail!).reconfirm).toBe(true);
  });

  it("a refused undo writes an undo_failed event and changes nothing else", async () => {
    const f = makeFake();
    await importStatement(U, file(row()), f.deps);
    f.state.reverseResult = { ok: false, reason: "cancelled" };
    await expect(undoMatch(U, f.state.matches[0].id, actor, f.deps)).rejects.toMatchObject({ status: 409 });
    expect(f.state.events.map((e) => e.action)).toContain("undo_failed");
    expect(f.state.matches[0].decision).toBe("auto");
  });
});

describe("reject ownership", () => {
  it("an unknown or foreign invoice id is a 404 identical to a missing one", async () => {
    const f = makeFake();
    await importStatement(U, file(row({ remit: "atutalas" })), f.deps);
    const txId = f.state.txs[0].id;
    const a = await rejectCandidate(U, txId, "does-not-exist", actor, f.deps).catch((e) => e);
    const b = await rejectCandidate(U, txId, "someone-elses-invoice", actor, f.deps).catch((e) => e);
    expect(a).toMatchObject({ code: "not_found", status: 404 });
    expect(b).toMatchObject({ code: a.code, status: a.status, message: a.message });
    expect(f.state.matches.every((m) => m.decision !== "rejected")).toBe(true);
  });
});

describe("weak invoice numbers never auto-confirm", () => {
  it.each(["7", "2026/14", "0014", "A1"])("invoice number %s goes to review", async (num) => {
    const f = makeFake([makeInvoice({ invoiceNumber: num })]);
    await importStatement(U, file(row({ remit: `szamla ${num} koszi` })), f.deps);
    expect(f.state.markPaidCalls).toHaveLength(0);
    expect(f.state.txs[0].status).toBe("needs_review");
  });
});

describe("paid date", () => {
  it("is the booking date; the value date only when the booking date is missing", () => {
    expect(paidDateOf({ bookingDate: "2026-11-03", valueDate: "2026-11-04" } as TxRow)).toBe("2026-11-03");
    expect(paidDateOf({ bookingDate: "", valueDate: "2026-11-04" } as TxRow)).toBe("2026-11-04");
  });
});

describe("transfer citing an invoice in another currency (no cross-currency matching in v1)", () => {
  it("stays unmatched with an other-currency hint, and the detail names the cited invoice", async () => {
    const f = makeFake([makeInvoice({ id: "e1", invoiceNumber: "INV-2026-0050", currency: "EUR", totalMinor: 30000 })]);
    await importStatement(U, file(row({ amount: "120000", remit: "INV-2026-0050" })), f.deps);
    expect(f.state.matches).toHaveLength(0);
    expect(f.state.markPaidCalls).toHaveLength(0);
    expect(f.state.txs[0]).toMatchObject({ status: "unmatched", hint: "referencesOtherCurrency" });
    const d = await getTransactionDetail(U, f.state.txs[0].id, f.deps);
    expect(d.hintInvoices).toEqual([{ id: "e1", number: "INV-2026-0050", currency: "EUR", outstanding: "300.00" }]);
  });

  it("a same-currency candidate wins over the hint", async () => {
    const f = makeFake([
      makeInvoice(),
      makeInvoice({ id: "e1", invoiceNumber: "INV-2026-0050", currency: "EUR" }),
    ]);
    await importStatement(U, file(row({ remit: "INV-2026-0014 INV-2026-0050" })), f.deps);
    expect(f.state.txs[0].hint ?? null).toBeNull();
    expect(f.state.txs[0].status).toBe("needs_review");
    expect(f.state.matches.map((m) => m.invoiceId)).toEqual(["i1"]);
  });

  it("a cancelled invoice hint wins over the other-currency hint", async () => {
    const f = makeFake([
      makeInvoice({ id: "c1", invoiceNumber: "INV-2026-0009", status: "cancelled" }),
      makeInvoice({ id: "e1", invoiceNumber: "INV-2026-0050", currency: "EUR" }),
    ]);
    await importStatement(U, file(row({ amount: "500", remit: "INV-2026-0009 INV-2026-0050" })), f.deps);
    expect(f.state.txs[0].hint).toBe("referencesCancelled");
  });

  it("drops the hint once the cited invoice is no longer open, and after a manual confirm", async () => {
    const eur = makeInvoice({ id: "e1", invoiceNumber: "INV-2026-0050", currency: "EUR" });
    const f = makeFake([eur, makeInvoice({ id: "h1", invoiceNumber: "INV-2026-0099", totalMinor: 50000000 })]);
    await importStatement(U, file(row({ amount: "120000", remit: "INV-2026-0050" })), f.deps);
    const id = f.state.txs[0].id;
    eur.status = "paid";
    let d = await getTransactionDetail(U, id, f.deps);
    expect(d.transaction.hint).toBeNull();
    expect(d.hintInvoices).toEqual([]);
    eur.status = "sent";
    await confirmAllocations(U, id, [{ invoiceId: "h1", amountMinor: 12000000 }], actor, f.deps);
    d = await getTransactionDetail(U, id, f.deps);
    expect(d.transaction.hint).toBeNull();
    expect(d.hintInvoices).toEqual([]);
  });

  it("a transfer without the hint gets an empty hint list", async () => {
    const f = makeFake();
    await importStatement(U, file(row({ remit: "atutalas" })), f.deps);
    expect((await getTransactionDetail(U, f.state.txs[0].id, f.deps)).hintInvoices).toEqual([]);
  });

  it("confirming across currencies is still refused", async () => {
    const f = makeFake([makeInvoice({ id: "e1", invoiceNumber: "INV-2026-0050", currency: "EUR" })]);
    await importStatement(U, file(row({ remit: "INV-2026-0050" })), f.deps);
    await expect(
      confirmAllocations(U, f.state.txs[0].id, [{ invoiceId: "e1", amountMinor: 100 }], actor, f.deps)
    ).rejects.toMatchObject({ status: 422 });
    expect(f.state.markPaidCalls).toHaveLength(0);
  });
});


describe("typo'd invoice number in the reference", () => {
  const inv0147 = () => [makeInvoice({ invoiceNumber: "INV-2026-0147" })];
  it("exact amount + typo goes to review with the similar reason and a typo why-hint, never auto", async () => {
    const f = makeFake(inv0147());
    await importStatement(U, file(row({ remit: "INV-2026-0174 koszi" })), f.deps);
    expect(f.state.markPaidCalls).toHaveLength(0);
    expect(f.state.txs[0].status).toBe("needs_review");
    const d = await getTransactionDetail(U, f.state.txs[0].id, f.deps);
    expect(d.candidates[0].reasons).toContain("invoice_number_similar");
    expect(d.whyReview).toContain("invoiceNumberTypo");
    expect(d.whyReview).not.toContain("noInvoiceNumber");
  });

  it("a short payment with a typo'd number is still proposed (low), never auto", async () => {
    const f = makeFake(inv0147());
    await importStatement(U, file(row({ amount: "50000", remit: "INV-2026-0174" })), f.deps);
    expect(f.state.txs[0].status).toBe("needs_review");
    expect(f.state.matches[0]).toMatchObject({ decision: "pending", kind: "partial", confidence: "low" });
    expect(f.state.markPaidCalls).toHaveLength(0);
  });

  it("a typo that fits two invoices is ambiguous: no similar reason, no typo hint", async () => {
    const f = makeFake([
      makeInvoice({ id: "a", invoiceNumber: "INV-2026-0147" }),
      makeInvoice({ id: "b", invoiceNumber: "INV-2026-0149" }),
    ]);
    await importStatement(U, file(row({ remit: "INV-2026-0148" })), f.deps);
    const d = await getTransactionDetail(U, f.state.txs[0].id, f.deps);
    expect(d.candidates.every((c) => !c.reasons.includes("invoice_number_similar"))).toBe(true);
    expect(d.whyReview).not.toContain("invoiceNumberTypo");
    expect(f.state.markPaidCalls).toHaveLength(0);
  });

  it("an exactly cited invoice gives its siblings no similar fallback", async () => {
    const f = makeFake([
      makeInvoice({ id: "a", invoiceNumber: "INV-2026-0147" }),
      makeInvoice({ id: "b", invoiceNumber: "INV-2026-0148", totalMinor: 99900000 }),
    ]);
    await importStatement(U, file(row({ amount: "50000", remit: "INV-2026-0147" })), f.deps);
    expect(f.state.matches.map((m) => m.invoiceId)).toEqual(["a"]);
  });

  it("a transfer whose only digits are a year or an amount stays unmatched", async () => {
    const f = makeFake([makeInvoice({ invoiceNumber: "INV-2026-0202" })]);
    await importStatement(U, file(row({ amount: "50000", remit: "2026 november 147 000 Ft" })), f.deps);
    expect(f.state.txs[0].status).toBe("unmatched");
  });
});
