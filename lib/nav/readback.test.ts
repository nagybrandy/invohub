// lib/nav/readback.test.ts
import { buildNavInvoiceXml } from "@/lib/nav/invoice-xml";
import { compareNavReadback, formatNavReadbackDiff, summarizeNavInvoiceXml } from "@/lib/nav/readback";
import { makeInvoice, makeLineItem } from "@/__tests__/fixtures/invoices";

const company = {
  name: "Me EV",
  taxNumber: "12345678-1-23",
  zipCode: "1052",
  city: "Budapest",
  address: "Váci u. 1.",
} as never;

describe("summarizeNavInvoiceXml", () => {
  it("extracts the key fields from our own generated XML", () => {
    const xml = buildNavInvoiceXml(makeInvoice({ lineItems: [makeLineItem(), makeLineItem({ id: "l2" })] }), company);
    expect(summarizeNavInvoiceXml(xml)).toEqual({
      invoiceNumber: "INV-2026-001",
      issueDate: "2026-06-01",
      supplierTaxNumber: "12345678",
      customerTaxNumber: "12345678",
      currency: "HUF",
      netAmount: "400.00",
      vatAmount: "108.00",
      grossAmount: "508.00",
      lineCount: 2,
    });
  });

  it("handles namespace-prefixed NAV echoes", () => {
    const xml = buildNavInvoiceXml(makeInvoice(), company)
      .replace(/<InvoiceData xmlns="([^"]+)"/, '<ns2:InvoiceData xmlns:ns2="$1"')
      .replace("</InvoiceData>", "</ns2:InvoiceData>");
    expect(summarizeNavInvoiceXml(xml)?.invoiceNumber).toBe("INV-2026-001");
  });

  it("returns null for unparseable XML", () => {
    expect(summarizeNavInvoiceXml("<a>")).toBeNull();
  });
});

describe("compareNavReadback", () => {
  const base = summarizeNavInvoiceXml(buildNavInvoiceXml(makeInvoice(), company))!;

  it("matches identical summaries", () => {
    expect(compareNavReadback(base, { ...base })).toEqual({ matches: true, diffs: [] });
  });

  it("compares amounts numerically, not as strings", () => {
    expect(compareNavReadback(base, { ...base, netAmount: "200.0" }).matches).toBe(true);
  });

  it("reports every differing field", () => {
    const result = compareNavReadback(base, { ...base, invoiceNumber: "X-1", grossAmount: "999.00", lineCount: 3 });
    expect(result.matches).toBe(false);
    expect(result.diffs.map((d) => d.field).sort()).toEqual(["grossAmount", "invoiceNumber", "lineCount"]);
    expect(result.diffs.find((d) => d.field === "grossAmount")).toEqual({
      field: "grossAmount",
      expected: "254.00",
      actual: "999.00",
    });
  });

  it("formats a short diff text", () => {
    const diff = compareNavReadback(base, { ...base, currency: "EUR" });
    expect(formatNavReadbackDiff(diff)).toContain("currency");
  });
});
