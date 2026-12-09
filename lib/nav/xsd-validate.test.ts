// lib/nav/xsd-validate.test.ts
import { buildNavInvoiceXml } from "@/lib/nav/invoice-xml";
import { validateInvoiceXml } from "@/lib/nav/xsd-validate";
import { makeInvoice, makeLineItem } from "@/__tests__/fixtures/invoices";

describe("validateInvoiceXml (structural fallback, no vendored XSD)", () => {
  it("accepts XML produced by buildNavInvoiceXml for a plain invoice", () => {
    const result = validateInvoiceXml(buildNavInvoiceXml(makeInvoice(), null));
    expect(result).toEqual({ ok: true, mode: "structural", errors: [] });
  });

  it("accepts an advance invoice (advanceData) and a storno with a reference block", () => {
    const advance = makeInvoice({ documentType: "advance" });
    expect(validateInvoiceXml(buildNavInvoiceXml(advance, null)).ok).toBe(true);

    const storno = makeInvoice({ documentType: "storno" });
    const xml = buildNavInvoiceXml(
      {
        ...storno,
        invoiceReference: { originalInvoiceNumber: "INV-1", modifyWithoutMaster: false, modificationIndex: 1 },
        lineNumberReferenceBase: 1,
      },
      null
    );
    expect(validateInvoiceXml(xml).ok).toBe(true);
  });

  it("accepts AAM and multi-line invoices", () => {
    const invoice = makeInvoice({
      lineItems: [makeLineItem({ id: "a", vatCategory: "AAM", vatRate: 0 }), makeLineItem({ id: "b" })],
    });
    expect(validateInvoiceXml(buildNavInvoiceXml(invoice, null)).ok).toBe(true);
  });

  it("rejects malformed (unclosed / mismatched) XML with a readable error", () => {
    const result = validateInvoiceXml("<InvoiceData><invoiceNumber>X</InvoiceData>");
    expect(result.ok).toBe(false);
    expect(result.errors[0]).toMatch(/nem jól formázott/i);
  });

  it("rejects empty input and non-XML text", () => {
    expect(validateInvoiceXml("").ok).toBe(false);
    expect(validateInvoiceXml("hello").ok).toBe(false);
  });

  it("rejects a wrong root element or missing namespace", () => {
    expect(validateInvoiceXml("<Foo/>").errors.join(" ")).toContain("InvoiceData");
    const xml = buildNavInvoiceXml(makeInvoice(), null).replace(/ xmlns="[^"]+"/, "");
    const result = validateInvoiceXml(xml);
    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toContain("http://schemas.nav.gov.hu/OSA/3.0/data");
  });

  it("rejects a missing required element, naming it", () => {
    const xml = buildNavInvoiceXml(makeInvoice(), null).replace(/<invoiceIssueDate>.*<\/invoiceIssueDate>/, "");
    const result = validateInvoiceXml(xml);
    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toContain("invoiceIssueDate");
  });

  it("rejects elements out of schema order", () => {
    const xml = buildNavInvoiceXml(makeInvoice(), null).replace(
      /(<lineNumber>1<\/lineNumber>)([\s\S]*?)(<lineExpressionIndicator>true<\/lineExpressionIndicator>)/,
      "$3$2$1"
    );
    const result = validateInvoiceXml(xml);
    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toMatch(/lineNumber/);
  });

  it("rejects an advanceData block without advanceIndicator", () => {
    const xml = buildNavInvoiceXml(makeInvoice({ documentType: "advance" }), null).replace(
      /<advanceIndicator>true<\/advanceIndicator>/,
      ""
    );
    const result = validateInvoiceXml(xml);
    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toContain("advanceIndicator");
  });

  it("rejects an invoice with no lines", () => {
    const xml = buildNavInvoiceXml(makeInvoice({ lineItems: [] }), null);
    const result = validateInvoiceXml(xml);
    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toContain("line");
  });
});
