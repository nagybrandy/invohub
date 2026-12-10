// lib/nav/invoice-xml.vat-codes.test.ts
// NAV OSA 3.0 vatExemption / vatOutOfScope case mapping (validations #31-34, #69).
import { buildNavInvoiceXml } from "@/lib/nav/invoice-xml";
import { makeInvoice } from "@/__tests__/fixtures/invoices";
import type { VatCategory } from "@/lib/invoices/types";

const EU_BUYER = { clientEuVatNumber: "DE123456789", clientTaxNumber: undefined, clientCountry: "Németország" };

function xmlFor(vatCategory: VatCategory, buyer: Record<string, unknown> = EU_BUYER) {
  return buildNavInvoiceXml(
    makeInvoice({
      ...buyer,
      lineItems: [{ id: "l1", description: "x", quantity: 1, unitPrice: 1000, vatRate: 0, vatCategory }],
    }),
    null
  );
}

const EXEMPT: Array<[VatCategory, string]> = [
  ["AAM", "AAM"],
  ["TAM", "TAM"],
  ["KBAET", "KBAET"],
  ["KBAUK", "KBAUK"],
];

describe("NAV vatExemption cases", () => {
  it.each(EXEMPT)("%s -> <vatExemption><case>%s", (category, code) => {
    const xml = xmlFor(category);
    expect(xml).toContain(`<vatExemption>`);
    expect(xml).toContain(`<case>${code}</case>`);
    expect(xml).not.toContain("<vatOutOfScope>");
  });

  it("KBAET reason says 'új közlekedési eszköz nélkül'", () => {
    expect(xmlFor("KBAET")).toContain("új közlekedési eszköz nélkül");
  });

  it("KBAUK reason names the new means of transport", () => {
    const xml = xmlFor("KBAUK");
    expect(xml).toContain("új közlekedési eszköz");
    expect(xml).not.toContain("nélkül");
  });
});

describe("NAV vatOutOfScope / reverse charge", () => {
  it("ATK -> vatOutOfScope ATK", () => {
    const xml = xmlFor("ATK");
    expect(xml).toContain("<vatOutOfScope>");
    expect(xml).toContain("<case>ATK</case>");
  });

  it("EUFAD37 (intra-EU B2B service) -> vatOutOfScope EUFAD37, not domestic reverse charge", () => {
    const xml = xmlFor("EUFAD37");
    expect(xml).toContain("<vatOutOfScope>");
    expect(xml).toContain("<case>EUFAD37</case>");
    expect(xml).toContain("<reason>Fordított adózás</reason>");
    expect(xml).not.toContain("vatDomesticReverseCharge");
    expect(xml).not.toContain("<vatExemption>");
  });

  it("FAD stays domestic reverse charge", () => {
    expect(xmlFor("FAD")).toContain("<vatDomesticReverseCharge>true</vatDomesticReverseCharge>");
  });
});

describe("legacy AHK", () => {
  it("is never emitted as a vatExemption case; submission is refused", () => {
    expect(() => xmlFor("AHK")).toThrow(/AHK/);
  });
});

describe("validation #69 / KBAET: buyer must be OTHER with a community VAT number", () => {
  const DOMESTIC = { clientTaxNumber: "12345678-1-23", clientEuVatNumber: undefined };
  const NO_VAT = { clientTaxNumber: undefined, clientEuVatNumber: undefined };

  it.each<VatCategory>(["EUFAD37", "KBAET"])("%s with an EU VAT-registered buyer is built", (category) => {
    const xml = xmlFor(category);
    expect(xml).toContain("<customerVatStatus>OTHER</customerVatStatus>");
    expect(xml).toContain("<communityVatNumber>DE123456789</communityVatNumber>");
  });

  it.each<VatCategory>(["EUFAD37", "KBAET"])("%s refuses a domestic buyer", (category) => {
    expect(() => xmlFor(category, DOMESTIC)).toThrow(/community VAT number/);
  });

  it.each<VatCategory>(["EUFAD37", "KBAET"])("%s refuses a buyer without any VAT number", (category) => {
    expect(() => xmlFor(category, NO_VAT)).toThrow(/community VAT number/);
  });

  it("other categories do not need a community VAT number", () => {
    expect(() => xmlFor("AAM", DOMESTIC)).not.toThrow();
    expect(() => xmlFor("KBAUK", NO_VAT)).not.toThrow();
  });
});
