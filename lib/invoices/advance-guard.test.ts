// lib/invoices/advance-guard.test.ts
import {
  AdvanceDeductionError,
  advanceDeductionErrorResponse,
  resolveAdvanceDeductions,
  resolveMirroredDeductions,
} from "@/lib/invoices/advance-guard";
import { buildDeductionLines } from "@/lib/invoices/advance-deduction";
import { calculateInvoiceTotals } from "@/lib/invoices/calculations";
import type { Invoice } from "@/lib/invoices/types";
import { makeInvoice, makeLineItem } from "@/__tests__/fixtures/invoices";

function advance(over: Partial<Invoice> = {}): Invoice {
  return makeInvoice({
    id: "adv-1",
    invoiceNumber: "ELO-2026-00001",
    documentType: "advance",
    status: "paid",
    clientId: "c1",
    lineItems: [makeLineItem({ id: "al", quantity: 1, unitPrice: 100000 })],
    ...over,
  });
}

function finalInvoice(adv: Invoice, over: Partial<Invoice> = {}): Invoice {
  return makeInvoice({
    id: "fin-1",
    invoiceNumber: "",
    status: "draft",
    clientId: "c1",
    lineItems: [makeLineItem({ id: "full", quantity: 1, unitPrice: 1000000 }), ...buildDeductionLines(adv)],
    ...over,
  });
}

function deps(advances: Invoice[], deducted: string[] = []) {
  return {
    loadAdvance: jest.fn(async (id: string) => advances.find((a) => a.id === id) ?? null),
    findDeducted: jest.fn(async () => new Set(deducted)),
  };
}

async function failure(promise: Promise<unknown>): Promise<AdvanceDeductionError> {
  try {
    await promise;
  } catch (e) {
    return e as AdvanceDeductionError;
  }
  throw new Error("expected AdvanceDeductionError");
}

describe("advanceDeductionErrorResponse", () => {
  it("maps a second deduction to 409 and the other refusals to 422, with stable codes", () => {
    expect(advanceDeductionErrorResponse(new AdvanceDeductionError("advanceAlreadyDeducted", "a"))).toEqual({
      status: 409,
      body: { error: expect.any(String), code: "advanceAlreadyDeducted", advanceInvoiceId: "a" },
    });
    expect(advanceDeductionErrorResponse(new AdvanceDeductionError("advanceNotFound", "a")).status).toBe(422);
    expect(advanceDeductionErrorResponse(new AdvanceDeductionError("advanceNotDeductible", "a")).status).toBe(422);
  });
});

describe("resolveAdvanceDeductions", () => {
  it("passes through an invoice without deduction lines and never queries", async () => {
    const d = deps([]);
    const lines = [makeLineItem()];
    expect(await resolveAdvanceDeductions(makeInvoice({ lineItems: lines }), d)).toBe(lines);
    expect(d.loadAdvance).not.toHaveBeenCalled();
    expect(d.findDeducted).not.toHaveBeenCalled();
  });

  it("rebuilds the deduction lines from the stored advance, ignoring tampered amounts", async () => {
    const adv = advance();
    const inv = finalInvoice(adv);
    const tampered = inv.lineItems.map((l) => (l.advanceDeduction ? { ...l, unitPrice: -999999 } : l));
    const lines = await resolveAdvanceDeductions({ ...inv, lineItems: tampered }, deps([adv]));
    const ded = lines.filter((l) => l.advanceDeduction);
    expect(ded).toHaveLength(1);
    expect(ded[0].unitPrice).toBe(-100000);
    expect(calculateInvoiceTotals(lines).totalAmount).toBe(1270000 - 127000);
    // full-consideration lines are untouched and stay first
    expect(lines[0].id).toBe("full");
  });

  it("refuses an advance of another account (not visible to the user-scoped loader)", async () => {
    const adv = advance();
    const error = await failure(resolveAdvanceDeductions(finalInvoice(adv), deps([])));
    expect(error).toBeInstanceOf(AdvanceDeductionError);
    expect(error.code).toBe("advanceNotFound");
  });

  it("refuses a second deduction of an advance a live final invoice already deducts", async () => {
    const adv = advance();
    const d = deps([adv], ["adv-1"]);
    const error = await failure(resolveAdvanceDeductions(finalInvoice(adv), d));
    expect(error.code).toBe("advanceAlreadyDeducted");
    expect(error.advanceInvoiceId).toBe("adv-1");
    // the invoice being saved is excluded from its own conflict check
    expect(d.findDeducted).toHaveBeenCalledWith(["adv-1"], "fin-1");
  });

  it("refuses a different partner, a different currency and a non-issued advance", async () => {
    const inv = (a: Invoice) => finalInvoice(a);
    expect((await failure(resolveAdvanceDeductions(inv(advance()), deps([advance({ clientId: "c2" })])))).code).toBe("advanceNotDeductible");
    expect((await failure(resolveAdvanceDeductions(inv(advance()), deps([advance({ currency: "EUR", exchangeRate: 390 })])))).code).toBe("advanceNotDeductible");
    expect((await failure(resolveAdvanceDeductions(inv(advance()), deps([advance({ status: "cancelled" })])))).code).toBe("advanceNotDeductible");
    expect((await failure(resolveAdvanceDeductions(inv(advance()), deps([advance({ documentType: "invoice" })])))).code).toBe("advanceNotDeductible");
  });

  it("refuses deduction lines on a document that is not a plain invoice", async () => {
    const adv = advance();
    const error = await failure(resolveAdvanceDeductions(finalInvoice(adv, { documentType: "proforma" }), deps([adv])));
    expect(error.code).toBe("advanceNotDeductible");
  });

  it("deducts several advances, each checked once", async () => {
    const a1 = advance();
    const a2 = advance({ id: "adv-2", invoiceNumber: "ELO-2026-00002" });
    const inv = finalInvoice(a1);
    const withBoth = { ...inv, lineItems: [...inv.lineItems, ...buildDeductionLines(a2)] };
    const d = deps([a1, a2]);
    const lines = await resolveAdvanceDeductions(withBoth, d);
    expect(lines.filter((l) => l.advanceDeduction)).toHaveLength(2);
    expect(d.loadAdvance).toHaveBeenCalledTimes(2);
    expect(d.findDeducted).toHaveBeenCalledWith(["adv-1", "adv-2"], "fin-1");
  });
});

describe("resolveMirroredDeductions (storno / helyesbítő of a final invoice)", () => {
  const adv = advance();
  const original = (): Invoice =>
    makeInvoice({
      id: "fin-1",
      invoiceNumber: "INV-2026-009",
      status: "unpaid",
      lineItems: [makeLineItem({ id: "full", quantity: 1, unitPrice: 1000000 }), ...buildDeductionLines(adv)],
    });
  const mirror = (orig: Invoice, over: Partial<Invoice> = {}): Invoice =>
    makeInvoice({
      id: "mod-1",
      documentType: "modify",
      status: "draft",
      invoiceNumber: "",
      modifiesInvoiceId: orig.id,
      // reversing line + editable copy per original line (helyesbítő draft shape)
      lineItems: orig.lineItems.flatMap((l) => [
        { ...l, id: `${l.id}-rev`, quantity: -1 },
        { ...l, id: `${l.id}-copy`, quantity: 1 },
      ]),
      ...over,
    });

  it("passes an honest mirror and takes the deduction snapshot from the original, not the client", () => {
    const orig = original();
    const m = mirror(orig);
    const tampered = m.lineItems.map((l) =>
      l.advanceDeduction ? { ...l, advanceDeduction: { ...l.advanceDeduction, advanceExchangeRate: 9 } } : l
    );
    const lines = resolveMirroredDeductions({ ...m, lineItems: tampered }, orig);
    const ded = lines.filter((l) => l.advanceDeduction);
    expect(ded).toHaveLength(2);
    expect(ded.every((l) => l.advanceDeduction!.advanceExchangeRate === 1)).toBe(true);
  });

  it("refuses a deduction of an advance the original never deducted (forged advanceInvoiceId)", () => {
    const orig = original();
    const m = mirror(orig);
    const forged = m.lineItems.map((l) =>
      l.advanceDeduction ? { ...l, advanceDeduction: { ...l.advanceDeduction, advanceInvoiceId: "other-adv" } } : l
    );
    expect(() => resolveMirroredDeductions({ ...m, lineItems: forged }, orig)).toThrow(AdvanceDeductionError);
  });

  it("refuses altered amounts, a bumped quantity, or no original at all", () => {
    const orig = original();
    const m = mirror(orig);
    const amount = m.lineItems.map((l) => (l.advanceDeduction ? { ...l, unitPrice: -1 } : l));
    expect(() => resolveMirroredDeductions({ ...m, lineItems: amount }, orig)).toThrow(AdvanceDeductionError);
    const qty = m.lineItems.map((l) => (l.advanceDeduction ? { ...l, quantity: 5 } : l));
    expect(() => resolveMirroredDeductions({ ...m, lineItems: qty }, orig)).toThrow(AdvanceDeductionError);
    expect(() => resolveMirroredDeductions(m, null)).toThrow(AdvanceDeductionError);
  });
});
