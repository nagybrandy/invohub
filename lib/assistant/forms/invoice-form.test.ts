import { validateNewPartnerFields } from "@/lib/assistant/forms/invoice-form";
import {
  FORM_VAT_OPTIONS,
  invoiceFormContext,
  isValidFormTaxNumber,
  parseFormNumber,
  strictParseInvoiceFormValues,
  validateInvoiceForm,
  vatCodeToLine,
} from "@/lib/assistant/forms/invoice-form";
import type { InvoiceFormValues } from "@/lib/assistant/cards";

const ctx = invoiceFormContext({ vatExempt: false });
const row = { description: "Könyvelés", quantity: 1, unit: "db", unitPrice: 50000, vat: "27" as const };
function values(over: Partial<InvoiceFormValues> = {}): InvoiceFormValues {
  return {
    partner: { mode: "saved", clientId: "c1", name: "Nagy Bendegúz" },
    lineItems: [row],
    issueDate: "2026-12-07",
    dueDate: "2026-12-15",
    paymentMethod: "transfer",
    currency: "HUF",
    ...over,
  };
}
const codes = (v: InvoiceFormValues, c = ctx) => validateInvoiceForm(v, c).map((e) => `${e.path}:${e.code}`);

describe("parseFormNumber", () => {
  it("accepts spaces as thousands separators and a decimal comma", () => {
    expect(parseFormNumber("15 000")).toBe(15000);
    expect(parseFormNumber("1,5")).toBe(1.5);
    expect(parseFormNumber(" 2.25 ")).toBe(2.25);
    expect(parseFormNumber("15 000")).toBe(15000);
  });
  it("returns null for empty or non-numeric text", () => {
    expect(parseFormNumber("")).toBeNull();
    expect(parseFormNumber("abc")).toBeNull();
    expect(parseFormNumber("1e3")).toBeNull();
  });
});

describe("vat options and mapping", () => {
  it("offers rates, AAM, TAM and FAD from one constant", () => {
    // "0" dropped (audit 2026-12-08 #4): a bare 0% line has no legal basis in the form.
    expect(FORM_VAT_OPTIONS).toEqual(["27", "18", "5", "AAM", "TAM", "FAD"]);
  });
  it("maps a rate to a normal line and a special code to its category at 0%", () => {
    expect(vatCodeToLine("27")).toEqual({ vatRate: 27, vatCategory: "normal" });
    expect(vatCodeToLine("0")).toEqual({ vatRate: 0, vatCategory: "normal" });
    expect(vatCodeToLine("AAM")).toEqual({ vatRate: 0, vatCategory: "AAM" });
    expect(vatCodeToLine("FAD")).toEqual({ vatRate: 0, vatCategory: "FAD" });
  });
  it("offers AAM only to a VAT-exempt company (owner rule, 2026-12-07)", () => {
    expect(ctx.vat).toEqual(["27", "18", "5", "TAM", "FAD"]);
    expect(codes(values({ lineItems: [{ ...row, vat: "AAM" }] }))).toContain("lineItems[0].vat:notAllowed");
  });
  it("maps TAM with its activity to the legal-reference reason", () => {
    expect(vatCodeToLine("TAM", "education")).toEqual({
      vatRate: 0,
      vatCategory: "TAM",
      vatExemptionReason: "Tárgyi adómentes – Áfa tv. 85. § (1) i) (oktatás, képzés)",
    });
  });
  it("locks the options to AAM for a VAT-exempt company", () => {
    const locked = invoiceFormContext({ vatExempt: true });
    expect(locked.vat).toEqual(["AAM"]);
    expect(locked.vatLocked).toBe("AAM");
    expect(codes(values({ lineItems: [{ ...row, vat: "27" }] }), locked)).toContain("lineItems[0].vat:notAllowed");
  });
});

describe("VAT choices that depend on the buyer and the activity", () => {
  const company = { mode: "new" as const, clientType: "company" as const, name: "Minta Kft", taxNumber: "12345678-2-42", country: "HU" };
  const person = { mode: "new" as const, clientType: "private" as const, name: "Kiss Anna", zipCode: "1111", city: "Budapest", address: "Fő u. 1", country: "HU" };
  it("refuses reverse charge for a new private buyer", () => {
    expect(codes(values({ partner: person, lineItems: [{ ...row, vat: "FAD" }] }))).toContain(
      "lineItems[0].vat:reverseChargeNeedsTaxNumber"
    );
  });
  it("refuses reverse charge for a foreign company with only an EU VAT number (not domestic reverse charge)", () => {
    const eu = { mode: "new" as const, clientType: "company" as const, name: "Muster GmbH", euVatNumber: "DE123456789", country: "DE" };
    expect(codes(values({ partner: eu, lineItems: [{ ...row, vat: "FAD" }] }))).toContain("lineItems[0].vat:reverseChargeNeedsTaxNumber");
  });
  it("accepts reverse charge for a new company buyer with a tax number", () => {
    expect(codes(values({ partner: company, lineItems: [{ ...row, vat: "FAD" }] }))).toEqual([]);
  });
  it("leaves a saved buyer's tax number to the server unless told", () => {
    expect(codes(values({ lineItems: [{ ...row, vat: "FAD" }] }))).toEqual([]);
    expect(
      validateInvoiceForm(values({ lineItems: [{ ...row, vat: "FAD" }] }), ctx, { buyerHasTaxNumber: false }).map((e) => e.code)
    ).toEqual(["reverseChargeNeedsTaxNumber"]);
  });
  it("asks for the activity of a TAM line", () => {
    expect(codes(values({ lineItems: [{ ...row, vat: "TAM" }] }))).toContain("lineItems[0].tamActivity:required");
    expect(codes(values({ lineItems: [{ ...row, vat: "TAM", tamActivity: "nope" as never }] }))).toContain(
      "lineItems[0].tamActivity:required"
    );
    expect(codes(values({ lineItems: [{ ...row, vat: "TAM", tamActivity: "sport" }] }))).toEqual([]);
  });
});

describe("validateInvoiceForm", () => {
  it("accepts a complete form", () => {
    expect(codes(values())).toEqual([]);
  });

  it("requires a chosen partner (candidates / empty are not enough)", () => {
    expect(codes(values({ partner: { mode: "empty" } }))).toContain("partner:required");
    expect(codes(values({ partner: { mode: "candidates", options: [{ id: "a", label: "A" }] } }))).toContain("partner:required");
    expect(codes(values({ partner: { mode: "saved", clientId: "", name: "x" } }))).toContain("partner:required");
  });

  it("private new buyer needs name, zip, city and street but no tax number", () => {
    const base = { mode: "new" as const, clientType: "private" as const, name: "Nagy Bendegúz", zipCode: "2100", city: "Gödöllő", address: "Szent János u. 14" };
    expect(codes(values({ partner: base }))).toEqual([]);
    expect(codes(values({ partner: { ...base, name: "N", zipCode: "", city: " ", address: "" } }))).toEqual([
      "partner.name:required",
      "partner.zipCode:required",
      "partner.city:required",
      "partner.address:required",
    ]);
  });

  it("company new buyer needs a name and a valid tax number", () => {
    const base = { mode: "new" as const, clientType: "company" as const, name: "Acme Kft.", taxNumber: "12345678-1-23" };
    expect(codes(values({ partner: base }))).toEqual([]);
    expect(codes(values({ partner: { ...base, taxNumber: "123" } }))).toEqual(["partner.taxNumber:invalid"]);
    expect(codes(values({ partner: { ...base, taxNumber: "" } }))).toEqual(["partner.taxNumber:required"]);
    expect(isValidFormTaxNumber("12345678-1-23")).toBe(true);
    expect(isValidFormTaxNumber("12345678")).toBe(false);
  });

  it("foreign company: needs an EU VAT number instead of a Hungarian tax number, and is not a private person", () => {
    const de = { mode: "new" as const, clientType: "company" as const, name: "Muster GmbH", country: "DE", euVatNumber: "DE123456789" };
    expect(codes(values({ partner: de }))).toEqual([]);
    expect(codes(values({ partner: { ...de, euVatNumber: "" } }))).toEqual(["partner.euVatNumber:required"]);
    expect(codes(values({ partner: { ...de, euVatNumber: "12" } }))).toEqual(["partner.euVatNumber:invalid"]);
    // A Hungarian number does not make a German company valid, and HU companies still need it.
    expect(codes(values({ partner: { ...de, country: "HU", euVatNumber: undefined, taxNumber: "" } }))).toEqual(["partner.taxNumber:required"]);
    // deriveNavCustomer: the snapshot the form path stores reads as a VAT-registered foreign company.
    const { deriveNavCustomer } = require("@/lib/nav/customer");
    const nav = deriveNavCustomer({ name: de.name, euVatNumber: de.euVatNumber, address: { country: "DE" } });
    expect(nav.vatStatus).toBe("OTHER");
    expect(nav.communityVatNumber).toBe("DE123456789");
  });

  it("needs 1 to 30 rows", () => {
    expect(codes(values({ lineItems: [] }))).toContain("lineItems:required");
    expect(codes(values({ lineItems: Array.from({ length: 31 }, () => row) }))).toContain("lineItems:tooMany");
  });

  it("checks every row field", () => {
    const bad = { description: " ", quantity: 0, unit: "x".repeat(21), unitPrice: -1, vat: null };
    expect(codes(values({ lineItems: [bad] }))).toEqual([
      "lineItems[0].description:required",
      "lineItems[0].quantity:mustBePositive",
      "lineItems[0].unit:tooLong",
      "lineItems[0].unitPrice:negative",
      "lineItems[0].vat:required",
    ]);
    expect(codes(values({ lineItems: [{ ...row, quantity: null, unitPrice: null }] }))).toEqual([
      "lineItems[0].quantity:required",
      "lineItems[0].unitPrice:required",
    ]);
    expect(codes(values({ lineItems: [{ ...row, unitPrice: Infinity }] }))).toContain("lineItems[0].unitPrice:invalid");
    expect(codes(values({ lineItems: [{ ...row, description: "x".repeat(201) }] }))).toContain("lineItems[0].description:tooLong");
  });

  it("checks dates, due >= issue, currency and payment method", () => {
    expect(codes(values({ issueDate: "2026-13-40" }))).toContain("issueDate:invalid");
    expect(codes(values({ dueDate: "tomorrow" }))).toContain("dueDate:invalid");
    expect(codes(values({ dueDate: "2026-12-01" }))).toContain("dueDate:beforeIssue");
    expect(codes(values({ currency: "XXX" }))).toContain("currency:notAllowed");
    expect(codes(values({ paymentMethod: "bitcoin" as never }))).toContain("paymentMethod:notAllowed");
  });
});

describe("strictParseInvoiceFormValues", () => {
  it("accepts a valid shape and rejects unknown keys at any level", () => {
    expect(strictParseInvoiceFormValues(values()).ok).toBe(true);
    expect(strictParseInvoiceFormValues({ ...values(), status: "sent" }).ok).toBe(false);
    expect(strictParseInvoiceFormValues(values({ lineItems: [{ ...row, vatCategory: "AAM" } as never] })).ok).toBe(false);
    expect(strictParseInvoiceFormValues(values({ partner: { mode: "saved", clientId: "c1", name: "x", userId: "v" } as never })).ok).toBe(false);
    expect(strictParseInvoiceFormValues(null).ok).toBe(false);
    expect(strictParseInvoiceFormValues(values({ lineItems: [{ ...row, vat: "TAM", tamActivity: "education" }] })).ok).toBe(true);
    expect(strictParseInvoiceFormValues(values({ lineItems: [{ ...row, vat: "TAM", tamActivity: 5 as never }] })).ok).toBe(false);
    const long = (n: number) => "x".repeat(n);
    expect(strictParseInvoiceFormValues(values({ lineItems: [{ ...row, description: long(1001) }] })).ok).toBe(false);
    expect(strictParseInvoiceFormValues(values({ partner: { mode: "saved", clientId: long(101), name: "x" } })).ok).toBe(false);
    expect(strictParseInvoiceFormValues(values({ partner: { mode: "new", clientType: "private", name: long(201) } })).ok).toBe(false);
    expect(strictParseInvoiceFormValues(values({ partner: { mode: "new", clientType: "private", name: "x", address: long(301) } })).ok).toBe(false);
    expect(strictParseInvoiceFormValues(values({ partner: { mode: "new", clientType: "private", name: "x", country: "hu" } })).ok).toBe(false);
    expect(strictParseInvoiceFormValues(values({ partner: { mode: "new", clientType: "private", name: "x", country: "HUN" } })).ok).toBe(false);
    expect(strictParseInvoiceFormValues(values({ partner: { mode: "new", clientType: "private", name: "x", country: "DE" } })).ok).toBe(true);
    expect(strictParseInvoiceFormValues(values({ currency: long(11) })).ok).toBe(false);
    expect(strictParseInvoiceFormValues({ ...values(), lineItems: "x" }).ok).toBe(false);
  });
});

describe("validateNewPartnerFields: country", () => {
  it("a 1-char or non-letter country is an error on `${prefix}country`", () => {
    const out: { path: string; code: string }[] = [];
    validateNewPartnerFields({ clientType: "private", name: "Nagy Péter", zipCode: "1011", city: "Budapest", address: "Fő u. 1", country: "1" }, "partner.", out);
    expect(out).toEqual([{ path: "partner.country", code: "invalid" }]);
  });
});
