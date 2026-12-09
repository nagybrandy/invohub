// lib/bank-matching/score.test.ts
import {
  findMatchCandidates,
  reviewQueue,
  scoreTransactionAgainstInvoice,
} from "@/lib/bank-matching/score";
import type { BankTransaction, MatchableInvoice } from "@/lib/bank-matching/types";

const invoice: MatchableInvoice = {
  id: "inv-1",
  invoiceNumber: "IH-2026/0042",
  clientName: "Kovács Éva Kft.",
  totalAmount: 127000,
  currency: "HUF",
  issueDate: "2026-09-01",
  dueDate: "2026-09-15",
  status: "sent",
};

const baseTx: BankTransaction = {
  id: "tx-1",
  amount: 127000,
  currency: "HUF",
  bookedAt: "2026-09-10",
  counterpartyName: "Kovacs Eva Kft",
  remittanceInfo: "IH-2026/0042",
};

describe("scoreTransactionAgainstInvoice", () => {
  it("marks amount + invoice number as exact and auto-finalizable", () => {
    const candidate = scoreTransactionAgainstInvoice(baseTx, invoice);
    expect(candidate).toMatchObject({
      confidence: "exact",
      autoFinalize: true,
    });
    expect(candidate?.reasons).toEqual(
      expect.arrayContaining([
        "amount_equal",
        "invoice_number_in_remittance",
      ]),
    );
  });

  it("never returns exact without an invoice number: amount + name + date is high", () => {
    const candidate = scoreTransactionAgainstInvoice(
      { ...baseTx, remittanceInfo: undefined },
      invoice,
    );
    expect(candidate?.confidence).toBe("high");
    expect(candidate?.autoFinalize).toBe(false);
  });

  it("matches the invoice number on boundaries, not as a raw substring", () => {
    const inv = { ...invoice, invoiceNumber: "INV-2026-0014" };
    const hit = (remittance: string) =>
      scoreTransactionAgainstInvoice({ ...baseTx, remittanceInfo: remittance }, inv)?.reasons.includes(
        "invoice_number_in_remittance",
      );
    expect(hit("INV-2026-00147")).toBe(false);
    expect(hit("inv 2026/0014 fizetes")).toBe(true);
    expect(hit("Szamla INV-2026-0014")).toBe(true);
    expect(hit("INV-2026-0014-1")).toBe(false);
    expect(hit("1INV-2026-0014")).toBe(false);
  });

  it("flags a typo'd invoice number as similar: more evidence, never exact or auto", () => {
    const inv = { ...invoice, invoiceNumber: "INV-2026-0147" };
    const typo = scoreTransactionAgainstInvoice({ ...baseTx, remittanceInfo: "INV-2026-0174" }, inv);
    const none = scoreTransactionAgainstInvoice({ ...baseTx, remittanceInfo: "havi dij" }, inv);
    expect(typo?.reasons).toContain("invoice_number_similar");
    expect(typo?.reasons).not.toContain("invoice_number_in_remittance");
    expect(typo?.confidence).not.toBe("exact");
    expect(typo?.autoFinalize).toBe(false);
    expect(typo!.score).toBeGreaterThan(none!.score);
  });

  it("findMatchCandidates only counts a typo when exactly one open invoice is a near miss", () => {
    const a = { ...invoice, id: "a", invoiceNumber: "INV-2026-0147" };
    const b = { ...invoice, id: "b", invoiceNumber: "INV-2026-0149" };
    const one = findMatchCandidates([{ ...baseTx, remittanceInfo: "INV-2026-0174" }], [a, b]);
    expect(one.find((c) => c.invoiceId === "a")?.reasons).toContain("invoice_number_similar");
    expect(one.find((c) => c.invoiceId === "b")?.reasons).not.toContain("invoice_number_similar");
    const two = findMatchCandidates([{ ...baseTx, remittanceInfo: "INV-2026-0148" }], [a, b]);
    expect(two.every((c) => !c.reasons.includes("invoice_number_similar"))).toBe(true);
  });

  it("does not add the similar reason when the exact number is present", () => {
    const inv = { ...invoice, invoiceNumber: "INV-2026-0147" };
    const exact = scoreTransactionAgainstInvoice({ ...baseTx, remittanceInfo: "INV-2026-0147" }, inv);
    expect(exact?.reasons).toContain("invoice_number_in_remittance");
    expect(exact?.reasons).not.toContain("invoice_number_similar");
  });

  it("keeps amount-only matches in review (not auto-finalize)", () => {
    const candidate = scoreTransactionAgainstInvoice(
      {
        ...baseTx,
        counterpartyName: "Ismeretlen Partner Zrt",
        remittanceInfo: "átutalás",
      },
      invoice,
    );
    expect(candidate?.autoFinalize).toBe(false);
    expect(candidate?.confidence).not.toBe("exact");
  });

  it("returns null when currency differs or amount is far", () => {
    expect(
      scoreTransactionAgainstInvoice({ ...baseTx, currency: "EUR" }, invoice),
    ).toBeNull();
    expect(
      scoreTransactionAgainstInvoice({ ...baseTx, amount: 50000 }, invoice),
    ).toBeNull();
  });

  it("ignores outgoing (non-credit) transactions", () => {
    expect(
      scoreTransactionAgainstInvoice({ ...baseTx, amount: -127000 }, invoice),
    ).toBeNull();
  });
});

describe("findMatchCandidates + reviewQueue", () => {
  it("ranks best invoice first and isolates review items", () => {
    const other: MatchableInvoice = {
      ...invoice,
      id: "inv-2",
      invoiceNumber: "IH-2026/0099",
      clientName: "Másik Cég Kft.",
      totalAmount: 127000,
    };

    const candidates = findMatchCandidates([baseTx], [other, invoice]);
    expect(candidates[0]?.invoiceId).toBe("inv-1");
    expect(candidates[0]?.autoFinalize).toBe(true);

    const uncertain = findMatchCandidates(
      [
        {
          ...baseTx,
          id: "tx-2",
          remittanceInfo: "",
          counterpartyName: "Ismeretlen",
        },
      ],
      [invoice],
    );
    expect(reviewQueue(uncertain).every((c) => !c.autoFinalize)).toBe(true);
  });
});
