// lib/invoices/advance-deduction.test.ts
import {
  advanceDeductionLabel,
  advancePaymentDate,
  buildDeductionLines,
  buildFinalInvoiceDraft,
  checkAdvanceDeductible,
  summarizeFinalInvoice,
} from "@/lib/invoices/advance-deduction";
import { calculateInvoiceTotals, vatSummaryByRate } from "@/lib/invoices/calculations";
import type { Invoice, InvoiceLineItem } from "@/lib/invoices/types";

function line(over: Partial<InvoiceLineItem> = {}): InvoiceLineItem {
  return {
    id: "l1",
    description: "Előleg",
    quantity: 1,
    unitPrice: 100000,
    vatRate: 27,
    vatCategory: "normal",
    ...over,
  };
}

function advance(over: Partial<Invoice> = {}): Invoice {
  return {
    id: "adv-1",
    invoiceNumber: "ELO-2026-00001",
    documentType: "advance",
    clientName: "Acme Kft.",
    clientId: "c1",
    issueDate: "2026-03-01",
    dueDate: "2026-03-09",
    status: "paid",
    currency: "HUF",
    lineItems: [line()],
    paidAt: "2026-03-05T10:00:00.000Z",
    createdAt: "2026-03-01T00:00:00.000Z",
    updatedAt: "2026-03-01T00:00:00.000Z",
    ...over,
  };
}

describe("buildDeductionLines", () => {
  it("mirrors the advance net and VAT as negative lines linked to it", () => {
    const lines = buildDeductionLines(advance());
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      description: "Előleg levonása – ELO-2026-00001",
      quantity: 1,
      unitPrice: -100000,
      vatRate: 27,
      vatCategory: "normal",
      advanceDeduction: {
        advanceInvoiceId: "adv-1",
        advanceInvoiceNumber: "ELO-2026-00001",
        advancePaymentDate: "2026-03-05",
        advanceExchangeRate: 1,
      },
    });
    const totals = calculateInvoiceTotals(lines);
    expect(totals.subtotal).toBe(-100000);
    expect(totals.vatTotal).toBe(-27000);
  });

  it("emits one deduction line per advance line, so the deduction cancels each line exactly", () => {
    const lines = buildDeductionLines(
      advance({
        lineItems: [
          line({ id: "a", unitPrice: 100000, vatRate: 27 }),
          line({ id: "b", unitPrice: 50000, vatRate: 5 }),
          line({ id: "c", unitPrice: 20000, vatRate: 27, quantity: 2 }),
        ],
      })
    );
    expect(lines).toHaveLength(3);
    expect(lines.map((l) => [l.vatRate, l.unitPrice])).toEqual([
      [27, -100000],
      [5, -50000],
      [27, -40000],
    ]);
    expect(lines.every((l) => l.advanceDeduction?.advanceInvoiceId === "adv-1")).toBe(true);
  });

  it("keeps an exempt category (AAM) as its own zero-VAT deduction line", () => {
    const lines = buildDeductionLines(
      advance({ lineItems: [line({ vatRate: 0, vatCategory: "AAM", vatExemptionReason: "Alanyi adómentes" })] })
    );
    expect(lines[0]).toMatchObject({ vatCategory: "AAM", vatRate: 0, unitPrice: -100000, vatExemptionReason: "Alanyi adómentes" });
  });

  it("uses the advance's own exchange rate and payment date for a foreign-currency advance", () => {
    const lines = buildDeductionLines(
      advance({ currency: "EUR", exchangeRate: 385.5, paidAt: undefined, fulfillmentDate: "2026-03-04" })
    );
    expect(lines[0].advanceDeduction).toMatchObject({ advanceExchangeRate: 385.5, advancePaymentDate: "2026-03-04" });
  });

  it("uses the localized label in English", () => {
    expect(advanceDeductionLabel("ELO-1", "en")).toBe("Advance deduction – ELO-1");
    expect(advanceDeductionLabel("ELO-1", "hu")).toBe("Előleg levonása – ELO-1");
  });
});

describe("advancePaymentDate", () => {
  it("prefers paidAt, then the fulfillment date, then the issue date", () => {
    expect(advancePaymentDate(advance())).toBe("2026-03-05");
    expect(advancePaymentDate(advance({ paidAt: undefined, fulfillmentDate: "2026-03-03" }))).toBe("2026-03-03");
    expect(advancePaymentDate(advance({ paidAt: undefined }))).toBe("2026-03-01");
  });
});

describe("summarizeFinalInvoice", () => {
  const full = [line({ id: "f1", unitPrice: 1000000, vatRate: 27 })];

  it("returns null when no line deducts an advance", () => {
    expect(summarizeFinalInvoice(full)).toBeNull();
  });

  it("shows full amount, per-advance deductions and the payable remainder", () => {
    const lines = [...full, ...buildDeductionLines(advance())];
    const summary = summarizeFinalInvoice(lines)!;
    expect(summary.fullGross).toBe(1270000);
    expect(summary.deductions).toEqual([
      { advanceInvoiceId: "adv-1", advanceInvoiceNumber: "ELO-2026-00001", gross: -127000 },
    ]);
    expect(summary.payable).toBe(1143000);
    expect(summary.payable).toBe(calculateInvoiceTotals(lines).totalAmount);
  });

  it("sums multiple advances with mixed VAT rates and keeps the VAT breakdown per rate after deduction", () => {
    const a1 = advance();
    const a2 = advance({
      id: "adv-2",
      invoiceNumber: "ELO-2026-00002",
      lineItems: [line({ unitPrice: 50000, vatRate: 5 })],
    });
    const lines = [
      line({ id: "f1", unitPrice: 800000, vatRate: 27 }),
      line({ id: "f2", unitPrice: 200000, vatRate: 5 }),
      ...buildDeductionLines(a1),
      ...buildDeductionLines(a2),
    ];
    const summary = summarizeFinalInvoice(lines)!;
    expect(summary.deductions.map((d) => d.gross)).toEqual([-127000, -52500]);
    expect(summary.payable).toBeCloseTo(800000 * 1.27 + 200000 * 1.05 - 127000 - 52500, 2);
    const vat = vatSummaryByRate(lines);
    expect(vat.find((r) => r.key === "27")).toMatchObject({ net: 700000, vat: 189000 });
    expect(vat.find((r) => r.key === "5")).toMatchObject({ net: 150000, vat: 7500 });
  });

  it("merges two lines of the same advance (mixed-rate) into one deduction entry", () => {
    const a = advance({ lineItems: [line({ unitPrice: 100000, vatRate: 27 }), line({ id: "b", unitPrice: 50000, vatRate: 5 })] });
    const summary = summarizeFinalInvoice([...full, ...buildDeductionLines(a)])!;
    expect(summary.deductions).toHaveLength(1);
    expect(summary.deductions[0].gross).toBe(-(127000 + 52500));
  });
});

describe("checkAdvanceDeductible", () => {
  const target = { clientId: "c1", clientName: "Acme Kft.", currency: "HUF" };

  it("accepts an issued advance of the same partner and currency", () => {
    expect(checkAdvanceDeductible(advance(), target)).toEqual({ ok: true });
  });

  it("rejects a non-advance, a draft, a cancelled advance and a missing number", () => {
    expect(checkAdvanceDeductible(advance({ documentType: "invoice" }), target)).toEqual({ ok: false, reason: "notAdvance" });
    expect(checkAdvanceDeductible(advance({ status: "draft", invoiceNumber: "" }), target)).toEqual({ ok: false, reason: "notIssued" });
    expect(checkAdvanceDeductible(advance({ status: "cancelled" }), target)).toEqual({ ok: false, reason: "notIssued" });
  });

  it("refuses a foreign-currency advance with no usable exchange rate (never deducted at rate 1)", () => {
    expect(checkAdvanceDeductible(advance({ currency: "EUR", exchangeRate: undefined }), { ...target, currency: "EUR" })).toEqual({ ok: false, reason: "exchangeRateMissing" });
    expect(checkAdvanceDeductible(advance({ currency: "EUR", exchangeRate: 0 }), { ...target, currency: "EUR" })).toEqual({ ok: false, reason: "exchangeRateMissing" });
    expect(checkAdvanceDeductible(advance({ currency: "EUR", exchangeRate: 390 }), { ...target, currency: "EUR" })).toEqual({ ok: true });
  });

  it("without a client id matches the partner by tax number, not by name", () => {
    const adv = (taxNumber?: string, name = "Acme Kft.") => advance({ clientId: undefined, clientName: name, clientTaxNumber: taxNumber });
    const tgt = (taxNumber?: string, name = "Acme Kft.") => ({ clientName: name, clientTaxNumber: taxNumber, currency: "HUF" });
    expect(checkAdvanceDeductible(adv("11111111-2-41"), tgt("22222222-2-41"))).toEqual({ ok: false, reason: "partnerMismatch" });
    expect(checkAdvanceDeductible(adv("11111111-2-41", "Acme"), tgt("11111111241", "ACME Kft."))).toEqual({ ok: true });
    expect(checkAdvanceDeductible(adv("11111111-2-41"), tgt(undefined))).toEqual({ ok: false, reason: "partnerMismatch" });
    expect(checkAdvanceDeductible(adv(undefined, "Kiss Anna"), tgt(undefined, "kiss anna"))).toEqual({ ok: true });
  });

  it("rejects a different currency or partner", () => {
    expect(checkAdvanceDeductible(advance({ currency: "EUR" }), target)).toEqual({ ok: false, reason: "currencyMismatch" });
    expect(checkAdvanceDeductible(advance({ clientId: "c2" }), target)).toEqual({ ok: false, reason: "partnerMismatch" });
  });

  it("falls back to the partner name only when neither side has a tax number", () => {
    expect(checkAdvanceDeductible(advance({ clientId: undefined, clientName: " acme kft. " }), { clientName: "Acme Kft.", currency: "HUF" })).toEqual({ ok: true });
    expect(checkAdvanceDeductible(advance({ clientId: undefined, clientName: "Other" }), { clientName: "Acme Kft.", currency: "HUF" })).toEqual({ ok: false, reason: "partnerMismatch" });
  });
});

describe("buildFinalInvoiceDraft", () => {
  it("is a normal invoice draft: advance lines copied (editable), deductions appended", () => {
    const a = advance();
    const draft = buildFinalInvoiceDraft([a], "2026-04-01");
    expect(draft.documentType).toBe("invoice");
    expect(draft.status).toBe("draft");
    expect(draft.invoiceNumber).toBe("");
    expect(draft.clientId).toBe("c1");
    expect(draft.currency).toBe("HUF");
    expect(draft.issueDate).toBe("2026-04-01");
    expect(draft.paidAt).toBeUndefined();
    expect(draft.originalInvoiceId).toBeUndefined();
    const regular = draft.lineItems.filter((l) => !l.advanceDeduction);
    const deductions = draft.lineItems.filter((l) => l.advanceDeduction);
    expect(regular).toHaveLength(1);
    expect(regular[0].id).not.toBe("l1");
    expect(regular[0].description).toBe("Előleg");
    expect(deductions).toHaveLength(1);
    expect(draft.lineItems.indexOf(deductions[0])).toBeGreaterThan(draft.lineItems.indexOf(regular[0]));
  });

  it("deducts several advances but copies the lines of the first only", () => {
    const a1 = advance();
    const a2 = advance({ id: "adv-2", invoiceNumber: "ELO-2026-00002" });
    const draft = buildFinalInvoiceDraft([a1, a2], "2026-04-01");
    expect(draft.lineItems.filter((l) => !l.advanceDeduction)).toHaveLength(1);
    expect(draft.lineItems.filter((l) => l.advanceDeduction)).toHaveLength(2);
  });
});
