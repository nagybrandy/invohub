import { VAT_RATES } from "@/lib/invoices/vat";
import { buildReceiptForm, receiptFormGross, receiptSummary, RECEIPT_FORM_MAX_LINES, strictParseReceiptFormValues, validateReceiptForm } from "@/lib/assistant/forms/receipt-form";
import type { ReceiptFormValues } from "@/lib/assistant/cards";

const line = { description: "Hajvágás", quantity: 1, unit: "db", unitPrice: 5000, vatRate: 27 };
const lines: ReceiptFormValues = { mode: "lines", lineItems: [line], totalAmount: null, paymentMethod: "cash", currency: "HUF" };
const total: ReceiptFormValues = { mode: "total", lineItems: [], totalAmount: 6350, paymentMethod: "card", currency: "HUF" };
const codes = (v: ReceiptFormValues) => validateReceiptForm(v).map((e) => `${e.path}:${e.code}`);

describe("validateReceiptForm", () => {
  it("accepts a complete lines receipt and a complete total receipt", () => {
    expect(codes(lines)).toEqual([]);
    expect(codes(total)).toEqual([]);
  });

  it("total mode: the gross total must be a number above zero; lines are ignored", () => {
    expect(codes({ ...total, totalAmount: null })).toEqual(["totalAmount:required"]);
    expect(codes({ ...total, totalAmount: 0 })).toEqual(["totalAmount:mustBePositive"]);
    expect(codes({ ...total, totalAmount: -5 })).toEqual(["totalAmount:mustBePositive"]);
    expect(codes({ ...total, totalAmount: Number.NaN })).toEqual(["totalAmount:invalid"]);
    expect(codes({ ...total, lineItems: [{ ...line, description: "" }] })).toEqual([]);
  });

  it("total mode of a VAT-registered company (vatRate key present): a known VAT rate is required", () => {
    expect(codes({ ...total, vatRate: 27 })).toEqual([]);
    expect(codes({ ...total, vatRate: 0 })).toEqual([]);
    expect(codes({ ...total, vatRate: null })).toEqual(["vatRate:required"]);
    expect(codes({ ...total, vatRate: 20 })).toEqual(["vatRate:notAllowed"]);
    // Without the key (AAM company) nothing is asked.
    expect(codes(total)).toEqual([]);
  });

  it("lines mode: at least one item, at most 30; the total is ignored", () => {
    expect(codes({ ...lines, lineItems: [] })).toEqual(["lineItems:required"]);
    expect(codes({ ...lines, lineItems: Array.from({ length: RECEIPT_FORM_MAX_LINES + 1 }, () => line) })).toEqual(["lineItems:tooMany"]);
    expect(codes({ ...lines, lineItems: Array.from({ length: RECEIPT_FORM_MAX_LINES }, () => line) })).toEqual([]);
    expect(codes({ ...lines, totalAmount: -1 })).toEqual([]);
  });

  it("line rules mirror validateReceiptInput: description, quantity > 0, price >= 0, a known VAT rate", () => {
    expect(codes({ ...lines, lineItems: [{ ...line, description: "  " }] })).toEqual(["lineItems[0].description:required"]);
    expect(codes({ ...lines, lineItems: [{ ...line, description: "x".repeat(201) }] })).toEqual(["lineItems[0].description:tooLong"]);
    expect(codes({ ...lines, lineItems: [{ ...line, quantity: 0 }] })).toEqual(["lineItems[0].quantity:mustBePositive"]);
    expect(codes({ ...lines, lineItems: [{ ...line, quantity: null }] })).toEqual(["lineItems[0].quantity:required"]);
    expect(codes({ ...lines, lineItems: [{ ...line, unitPrice: -1 }] })).toEqual(["lineItems[0].unitPrice:negative"]);
    expect(codes({ ...lines, lineItems: [{ ...line, unitPrice: 0 }] })).toEqual([]);
    expect(codes({ ...lines, lineItems: [{ ...line, unit: "x".repeat(21) }] })).toEqual(["lineItems[0].unit:tooLong"]);
    expect(codes({ ...lines, lineItems: [{ ...line, vatRate: null }] })).toEqual(["lineItems[0].vatRate:required"]);
    expect(codes({ ...lines, lineItems: [{ ...line, vatRate: 20 }] })).toEqual(["lineItems[0].vatRate:notAllowed"]);
    for (const r of VAT_RATES) expect(codes({ ...lines, lineItems: [{ ...line, vatRate: r }] })).toEqual([]);
  });

  it("payment method, currency and buyer name", () => {
    expect(codes({ ...total, paymentMethod: "crypto" as never })).toEqual(["paymentMethod:notAllowed"]);
    expect(codes({ ...total, currency: "eur" })).toEqual(["currency:invalid"]);
    // Receipts are HUF only (NAV daily report has no exchange rate for them).
    expect(codes({ ...total, currency: "CHF" })).toEqual(["currency:notAllowed"]);
    expect(codes({ ...total, clientName: "x".repeat(101) })).toEqual(["clientName:tooLong"]);
    expect(codes({ ...total, clientName: "Nagy Péter" })).toEqual([]);
  });
});

describe("receiptFormGross / receiptSummary", () => {
  it("uses the tool's own calculation: net x (1 + rate), rounded to 2 decimals", () => {
    expect(receiptFormGross(lines)).toBe(6350);
    expect(receiptFormGross({ ...lines, lineItems: [{ ...line, quantity: 2, unitPrice: 1000, vatRate: 27 }] })).toBe(2540);
    expect(receiptFormGross(total)).toBe(6350);
  });

  it("is null while the values are incomplete", () => {
    expect(receiptFormGross({ ...lines, lineItems: [{ ...line, vatRate: null }] })).toBeNull();
    expect(receiptFormGross({ ...total, totalAmount: null })).toBeNull();
  });

  it("builds the confirm summary of a stored receipt input", () => {
    expect(receiptSummary({ currency: "HUF", paymentMethod: "cash", lineItems: [{ description: "x", quantity: 2, unitPrice: 1000, vatRate: 27 }] })).toEqual({
      clientName: undefined,
      gross: 2540,
      currency: "HUF",
      willSubmitToNav: false,
      paymentMethod: "cash",
      lines: [{ description: "x", quantity: 2, unitPrice: 1000, vatRate: 27 }],
    });
    expect(receiptSummary({ currency: "EUR", clientName: "Acme", totalAmount: 50 })).toMatchObject({ gross: 50, clientName: "Acme" });
  });
});

describe("buildReceiptForm", () => {
  it("defaults to a total receipt, cash, HUF; the missing path is the total", () => {
    const f = buildReceiptForm({});
    expect(f).toMatchObject({ type: "form", kind: "receipt", missing: ["totalAmount"], options: { currencies: ["HUF"] } });
    expect(f.values).toMatchObject({ mode: "total", totalAmount: null, paymentMethod: "cash", currency: "HUF", lineItems: [] });
    expect(f.formId).toEqual(expect.any(String));
  });

  it("prefills what the model gave; a foreign currency becomes HUF (receipts are HUF only)", () => {
    const f = buildReceiptForm({ clientName: " Nagy Péter ", currency: "CHF", paymentMethod: "card" });
    expect(f.values).toMatchObject({ clientName: "Nagy Péter", currency: "HUF", paymentMethod: "card" });
    expect(f.options.currencies).toEqual(["HUF"]);
  });

  it("given items it opens in lines mode with those rows", () => {
    const f = buildReceiptForm({ lineItems: [{ description: "x", quantity: 1, unitPrice: 10, vatRate: 5 }] });
    expect(f.values.mode).toBe("lines");
    expect(f.values.lineItems).toEqual([{ description: "x", quantity: 1, unit: "db", unitPrice: 10, vatRate: 5 }]);
    expect(f.missing).toEqual([]);
  });

  it("a given total opens in total mode", () => {
    expect(buildReceiptForm({ totalAmount: 1000 }).values).toMatchObject({ mode: "total", totalAmount: 1000 });
  });

  it("askVatRate puts an empty VAT rate on the card and marks it missing; without it there is no key", () => {
    const asked = buildReceiptForm({ totalAmount: 1000 }, { askVatRate: true });
    expect(asked.values.vatRate).toBeNull();
    expect(asked.missing).toEqual(["vatRate"]);
    expect(buildReceiptForm({ totalAmount: 1000, vatRate: 5 }, { askVatRate: true }).missing).toEqual([]);
    expect("vatRate" in buildReceiptForm({ totalAmount: 1000 }).values).toBe(false);
  });

  it("the confirm summary of a total receipt shows its VAT rate", () => {
    expect(receiptSummary({ totalAmount: 5000, vatRate: 27 })).toMatchObject({ gross: 5000, vatRate: 27 });
    expect(receiptSummary({ totalAmount: 5000 }).vatRate).toBeUndefined();
  });
});

describe("strictParseReceiptFormValues", () => {
  it("accepts a well-formed body and refuses unknown keys anywhere", () => {
    expect(strictParseReceiptFormValues(lines)).toEqual({ ok: true, value: lines });
    expect(strictParseReceiptFormValues(total).ok).toBe(true);
    expect(strictParseReceiptFormValues({ ...total, vatRate: 27 }).ok).toBe(true);
    expect(strictParseReceiptFormValues({ ...total, vatRate: null }).ok).toBe(true);
    expect(strictParseReceiptFormValues({ ...total, vatRate: "27" }).ok).toBe(false);
    expect(strictParseReceiptFormValues({ ...total, userId: "x" }).ok).toBe(false);
    expect(strictParseReceiptFormValues({ ...lines, lineItems: [{ ...line, vatCategory: "AAM" }] }).ok).toBe(false);
  });

  it("refuses wrong shapes", () => {
    expect(strictParseReceiptFormValues(null).ok).toBe(false);
    expect(strictParseReceiptFormValues([]).ok).toBe(false);
    expect(strictParseReceiptFormValues({ ...total, mode: "x" }).ok).toBe(false);
    expect(strictParseReceiptFormValues({ ...total, lineItems: "no" }).ok).toBe(false);
    expect(strictParseReceiptFormValues({ ...total, totalAmount: "5" }).ok).toBe(false);
    expect(strictParseReceiptFormValues({ ...total, paymentMethod: 3 }).ok).toBe(false);
    expect(strictParseReceiptFormValues({ ...total, currency: undefined }).ok).toBe(false);
    expect(strictParseReceiptFormValues({ ...total, clientName: 5 }).ok).toBe(false);
    expect(strictParseReceiptFormValues({ ...lines, lineItems: [{ ...line, quantity: "1" }] }).ok).toBe(false);
    expect(strictParseReceiptFormValues({ ...lines, lineItems: [{ ...line, description: 5 }] }).ok).toBe(false);
    expect(strictParseReceiptFormValues({ ...lines, lineItems: Array.from({ length: 101 }, () => line) }).ok).toBe(false);
  });
});
