// lib/invoices/e-invoice/ubl.test.ts
import { execFileSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { makeInvoice, makeLineItem } from "@/__tests__/fixtures/invoices";
import {
  buildUblEInvoice,
  eInvoiceFilename,
  toUneceUnitCode,
  type EInvoiceInput,
  type EInvoiceSeller,
} from "@/lib/invoices/e-invoice/ubl";
import type { Invoice } from "@/lib/invoices/types";
import { extractAllTags, extractTag } from "@/lib/nav/xml-utils";

const SCHEMA_DIR = path.join(__dirname, "schema", "ubl-2.1", "maindoc");
const SAMPLES_DIR = path.join(__dirname, "__samples__");

const seller: EInvoiceSeller = {
  name: "Minta Béla e.v.",
  taxNumber: "12345678-2-42",
  address: "Fő utca 1.",
  city: "Budapest",
  zipCode: "1011",
  country: "HU",
  bankAccount: "11111111-22222222-33333333",
};

const buyer: Partial<Invoice> = {
  clientName: "Acme Kft.",
  clientTaxNumber: "87654321-2-13",
  clientZipCode: "6720",
  clientCity: "Szeged",
  clientAddress: "Kárász utca 5.",
  clientCountry: "HU",
};

function input(overrides: Partial<Invoice> = {}, extra: Partial<EInvoiceInput> = {}): EInvoiceInput {
  return {
    invoice: makeInvoice({ ...buyer, invoiceNumber: "INV-2026-00001", paymentMethod: "transfer", ...overrides }),
    seller,
    ...extra,
  };
}

function build(overrides: Partial<Invoice> = {}, extra: Partial<EInvoiceInput> = {}) {
  const result = buildUblEInvoice(input(overrides, extra));
  if (!result.ok) throw new Error(`expected ok, got ${JSON.stringify(result.problems)}`);
  return result;
}

/** Text of every element with this local name, at any depth. */
const all = (xml: string, tag: string) => extractAllTags(xml, tag);

describe("buildUblEInvoice — standard domestic invoice", () => {
  const { xml, documentKind } = build({ fulfillmentDate: "2026-05-30" });

  it("is a UBL 2.1 Invoice declaring EN 16931 conformance", () => {
    expect(documentKind).toBe("Invoice");
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
    expect(xml).toContain('<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"');
    expect(extractTag(xml, "CustomizationID")).toBe("urn:cen.eu:en16931:2017");
    expect(extractTag(xml, "InvoiceTypeCode")).toBe("380");
  });

  it("carries number, dates and currency (BT-1, BT-2, BT-9, BT-72, BT-5)", () => {
    expect(extractTag(xml, "ID")).toBe("INV-2026-00001");
    expect(extractTag(xml, "IssueDate")).toBe("2026-06-01");
    expect(extractTag(xml, "DueDate")).toBe("2026-06-15");
    expect(extractTag(xml, "ActualDeliveryDate")).toBe("2026-05-30");
    expect(extractTag(xml, "DocumentCurrencyCode")).toBe("HUF");
    expect(xml).not.toContain("TaxCurrencyCode");
  });

  it("identifies the seller by HU VAT id (BT-31) and full Hungarian tax number (BT-32, BT-30)", () => {
    const supplier = extractTag(xml, "AccountingSupplierParty")!;
    expect(extractTag(supplier, "RegistrationName")).toBe("Minta Béla e.v.");
    expect(all(supplier, "CompanyID")).toEqual(["HU12345678", "12345678-2-42", "12345678-2-42"]);
    expect(extractTag(supplier, "IdentificationCode")).toBe("HU");
    expect(extractTag(supplier, "CityName")).toBe("Budapest");
  });

  it("identifies the buyer with address and tax numbers (BT-44, BT-47, BT-48)", () => {
    const customer = extractTag(xml, "AccountingCustomerParty")!;
    expect(extractTag(customer, "RegistrationName")).toBe("Acme Kft.");
    expect(extractTag(customer, "StreetName")).toBe("Kárász utca 5.");
    expect(extractTag(customer, "PostalZone")).toBe("6720");
    expect(all(customer, "CompanyID")).toEqual(["HU87654321", "87654321-2-13"]);
  });

  it("pays by credit transfer to the seller's account, referencing the invoice number", () => {
    const means = extractTag(xml, "PaymentMeans")!;
    expect(extractTag(means, "PaymentMeansCode")).toBe("30");
    expect(extractTag(means, "PaymentID")).toBe("INV-2026-00001");
    expect(extractTag(means, "ID")).toBe("11111111-22222222-33333333");
  });

  it("totals and VAT breakdown are consistent (BR-CO-10, BR-CO-13–17)", () => {
    expect(xml).toContain('<cbc:LineExtensionAmount currencyID="HUF">200.00</cbc:LineExtensionAmount>');
    expect(xml).toContain('<cbc:TaxExclusiveAmount currencyID="HUF">200.00</cbc:TaxExclusiveAmount>');
    expect(xml).toContain('<cbc:TaxInclusiveAmount currencyID="HUF">254.00</cbc:TaxInclusiveAmount>');
    expect(xml).toContain('<cbc:PayableAmount currencyID="HUF">254.00</cbc:PayableAmount>');
    const subtotal = extractTag(xml, "TaxSubtotal")!;
    expect(subtotal).toContain('<cbc:TaxableAmount currencyID="HUF">200.00</cbc:TaxableAmount>');
    expect(subtotal).toContain('<cbc:TaxAmount currencyID="HUF">54.00</cbc:TaxAmount>');
    expect(extractTag(subtotal, "ID")).toBe("S");
    expect(extractTag(subtotal, "Percent")).toBe("27");
  });

  it("emits one line with quantity, unit code, net amount and price", () => {
    const line = extractTag(xml, "InvoiceLine")!;
    expect(line).toContain('<cbc:InvoicedQuantity unitCode="H87">2</cbc:InvoicedQuantity>');
    expect(line).toContain('<cbc:LineExtensionAmount currencyID="HUF">200.00</cbc:LineExtensionAmount>');
    expect(extractTag(line, "Name")).toBe("Consulting");
    expect(line).toContain('<cbc:PriceAmount currencyID="HUF">100</cbc:PriceAmount>');
  });

  it("puts the invoice notes in BT-22 and escapes XML", () => {
    const { xml: escaped } = build({ notes: "Fizetés <30 nap> & köszönjük" });
    expect(escaped).toContain("<cbc:Note>Fizetés &lt;30 nap&gt; &amp; köszönjük</cbc:Note>");
  });

  it("falls back to the issue date when there is no fulfilment date", () => {
    expect(extractTag(build().xml, "ActualDeliveryDate")).toBe("2026-06-01");
  });
});

describe("buildUblEInvoice — VAT categories", () => {
  it("AAM (alanyi adómentes) → E with exemption reason, no derived VAT id", () => {
    const { xml } = build(
      { lineItems: [makeLineItem({ vatCategory: "AAM", vatRate: 0 })] },
      { seller: { ...seller, taxNumber: "12345678-1-42" } }
    );
    const subtotal = extractTag(xml, "TaxSubtotal")!;
    expect(extractTag(subtotal, "ID")).toBe("E");
    expect(extractTag(subtotal, "Percent")).toBe("0");
    expect(extractTag(subtotal, "TaxExemptionReason")).toBe("Alanyi adómentes");
    expect(all(extractTag(xml, "AccountingSupplierParty")!, "CompanyID")).toEqual(["12345678-1-42", "12345678-1-42"]);
    expect(xml).toContain('<cbc:PayableAmount currencyID="HUF">200.00</cbc:PayableAmount>');
  });

  it("uses the seller's explicit EU VAT number when set", () => {
    const { xml } = build({}, { seller: { ...seller, euVatNumber: "HU 1234 5678" } });
    expect(all(extractTag(xml, "AccountingSupplierParty")!, "CompanyID")[0]).toBe("HU12345678");
  });

  it("AAM + TAM share one E breakdown with both reasons", () => {
    const { xml } = build({
      lineItems: [
        makeLineItem({ id: "a", vatCategory: "AAM", vatRate: 0 }),
        makeLineItem({ id: "b", vatCategory: "TAM", vatRate: 0, vatExemptionReason: "Áfa tv. 85. § (1) e)" }),
      ],
    });
    const subtotals = all(xml, "TaxSubtotal");
    expect(subtotals).toHaveLength(1);
    expect(extractTag(subtotals[0], "TaxExemptionReason")).toBe("Alanyi adómentes; Áfa tv. 85. § (1) e)");
    expect(subtotals[0]).toContain('<cbc:TaxableAmount currencyID="HUF">400.00</cbc:TaxableAmount>');
  });

  it("FAD (fordított adózás) → AE with VATEX-EU-AE and the buyer's VAT id", () => {
    const { xml } = build({ lineItems: [makeLineItem({ vatCategory: "FAD", vatRate: 0 })] });
    const subtotal = extractTag(xml, "TaxSubtotal")!;
    expect(extractTag(subtotal, "ID")).toBe("AE");
    expect(extractTag(subtotal, "TaxExemptionReasonCode")).toBe("VATEX-EU-AE");
    expect(extractTag(subtotal, "TaxExemptionReason")).toBe("Fordított adózás");
    expect(all(extractTag(xml, "AccountingCustomerParty")!, "CompanyID")[0]).toBe("HU87654321");
  });

  it("KBAET → K (intra-community) with deliver-to country", () => {
    const { xml } = build({
      clientTaxNumber: undefined,
      clientEuVatNumber: "DE123456789",
      clientCountry: "DE",
      lineItems: [makeLineItem({ vatCategory: "KBAET", vatRate: 0 })],
    });
    expect(extractTag(extractTag(xml, "TaxSubtotal")!, "ID")).toBe("K");
    expect(extractTag(xml, "TaxExemptionReasonCode")).toBe("VATEX-EU-IC");
    expect(extractTag(extractTag(xml, "Delivery")!, "IdentificationCode")).toBe("DE");
    expect(all(extractTag(xml, "AccountingCustomerParty")!, "CompanyID")).toEqual(["DE123456789"]);
  });

  it("KBAUK → K and EUFAD37 → AE (codes added with the NAV exemption-code fix)", () => {
    const eu = { clientTaxNumber: undefined, clientEuVatNumber: "DE123456789", clientCountry: "DE" };
    const kbauk = build({ ...eu, lineItems: [makeLineItem({ vatCategory: "KBAUK", vatRate: 0 })] }).xml;
    expect(extractTag(extractTag(kbauk, "TaxSubtotal")!, "ID")).toBe("K");
    const eufad = build({ ...eu, lineItems: [makeLineItem({ vatCategory: "EUFAD37", vatRate: 0 })] }).xml;
    expect(extractTag(extractTag(eufad, "TaxSubtotal")!, "ID")).toBe("AE");
    expect(extractTag(eufad, "TaxExemptionReasonCode")).toBe("VATEX-EU-AE");
  });

  it("ATK → O without any VAT identifier and without a rate", () => {
    const { xml } = build({ lineItems: [makeLineItem({ vatCategory: "ATK", vatRate: 0 })] });
    const subtotal = extractTag(xml, "TaxSubtotal")!;
    expect(extractTag(subtotal, "ID")).toBe("O");
    expect(subtotal).not.toContain("Percent");
    expect(all(extractTag(xml, "AccountingSupplierParty")!, "CompanyID")).toEqual(["12345678-2-42", "12345678-2-42"]);
    expect(all(extractTag(xml, "AccountingCustomerParty")!, "CompanyID")).toEqual(["87654321-2-13"]);
  });

  it("refuses ATK mixed with another category (BR-O-11)", () => {
    const result = buildUblEInvoice(
      input({
        lineItems: [
          makeLineItem({ id: "a", vatCategory: "ATK", vatRate: 0 }),
          makeLineItem({ id: "b" }),
        ],
      })
    );
    expect(result).toEqual({ ok: false, problems: [{ field: "lineItems", code: "outOfScopeMixed" }] });
  });

  it("several rates → one breakdown per rate, highest first", () => {
    const { xml } = build({
      lineItems: [
        makeLineItem({ id: "a", vatRate: 5, unitPrice: 1000, quantity: 1 }),
        makeLineItem({ id: "b", vatRate: 27, unitPrice: 333.33, quantity: 3 }),
      ],
    });
    const subtotals = all(xml, "TaxSubtotal");
    expect(subtotals.map((s) => extractTag(s, "Percent"))).toEqual(["27", "5"]);
    // 999.99 × 27% = 269.9973 → 270.00; 1000 × 5% = 50.00
    expect(subtotals[0]).toContain('<cbc:TaxAmount currencyID="HUF">270.00</cbc:TaxAmount>');
    expect(xml).toContain('<cbc:TaxInclusiveAmount currencyID="HUF">2319.99</cbc:TaxInclusiveAmount>');
  });
});

describe("buildUblEInvoice — foreign currency", () => {
  it("adds TaxCurrencyCode HUF, the VAT total in HUF (BT-111) and the rate as a note", () => {
    const { xml } = build({ currency: "EUR", exchangeRate: 390.5 });
    expect(extractTag(xml, "DocumentCurrencyCode")).toBe("EUR");
    expect(extractTag(xml, "TaxCurrencyCode")).toBe("HUF");
    expect(xml).toContain('<cbc:TaxAmount currencyID="EUR">54.00</cbc:TaxAmount>');
    expect(xml).toContain('<cac:TaxTotal><cbc:TaxAmount currencyID="HUF">21087.00</cbc:TaxAmount></cac:TaxTotal>');
    expect(all(xml, "Note")).toContain("Árfolyam: 1 EUR = 390.5 HUF");
  });

  it("refuses a foreign-currency invoice without an exchange rate", () => {
    const result = buildUblEInvoice(input({ currency: "EUR", exchangeRate: undefined }));
    expect(result).toEqual({ ok: false, problems: [{ field: "exchangeRate", code: "missing" }] });
  });
});

describe("buildUblEInvoice — document types", () => {
  it("storno → CreditNote 381 with positive amounts and a reference to the original", () => {
    const { xml, documentKind } = build(
      {
        documentType: "storno",
        invoiceNumber: "INV-2026-00002",
        originalInvoiceId: "inv-0",
        lineItems: [makeLineItem({ quantity: -2 })],
      },
      { referencedInvoiceNumber: "INV-2026-00001" }
    );
    expect(documentKind).toBe("CreditNote");
    expect(xml).toContain('<CreditNote xmlns="urn:oasis:names:specification:ubl:schema:xsd:CreditNote-2"');
    expect(extractTag(xml, "CreditNoteTypeCode")).toBe("381");
    expect(extractTag(extractTag(xml, "BillingReference")!, "ID")).toBe("INV-2026-00001");
    expect(xml).toContain('<cbc:CreditedQuantity unitCode="H87">2</cbc:CreditedQuantity>');
    expect(xml).toContain('<cbc:PayableAmount currencyID="HUF">254.00</cbc:PayableAmount>');
    expect(extractTag(xml, "PaymentDueDate")).toBe("2026-06-15");
    expect(xml).not.toContain("<cbc:DueDate>");
  });

  it("helyesbítő → Invoice 384 (corrected invoice) keeping signed lines", () => {
    const { xml } = build(
      {
        documentType: "modify",
        modifiesInvoiceId: "inv-0",
        lineItems: [makeLineItem({ id: "a", quantity: -2 }), makeLineItem({ id: "b", quantity: 3 })],
      },
      { referencedInvoiceNumber: "INV-2026-00001" }
    );
    expect(extractTag(xml, "InvoiceTypeCode")).toBe("384");
    expect(extractTag(extractTag(xml, "BillingReference")!, "ID")).toBe("INV-2026-00001");
    expect(xml).toContain('<cbc:InvoicedQuantity unitCode="H87">-2</cbc:InvoicedQuantity>');
    expect(xml).toContain('<cbc:PayableAmount currencyID="HUF">127.00</cbc:PayableAmount>');
  });

  it("a negative unit price is moved to the quantity (BR-27: price must not be negative)", () => {
    const { xml } = build({ lineItems: [makeLineItem({ quantity: 1, unitPrice: -50 })] });
    expect(xml).toContain('<cbc:InvoicedQuantity unitCode="H87">-1</cbc:InvoicedQuantity>');
    expect(xml).toContain('<cbc:PriceAmount currencyID="HUF">50</cbc:PriceAmount>');
  });

  it("előlegszámla → 386 (prepayment invoice)", () => {
    expect(extractTag(build({ documentType: "advance" }).xml, "InvoiceTypeCode")).toBe("386");
  });

  it("refuses storno/helyesbítő without the referenced invoice number", () => {
    const result = buildUblEInvoice(input({ documentType: "storno", originalInvoiceId: "inv-0" }));
    expect(result).toEqual({ ok: false, problems: [{ field: "referencedInvoiceNumber", code: "missing" }] });
  });

  it.each([
    ["a draft", { status: "draft", invoiceNumber: "" }],
    ["a proforma (díjbekérő)", { documentType: "proforma" }],
  ] as const)("refuses %s — not an issued invoice", (_label, overrides) => {
    const result = buildUblEInvoice(input(overrides as Partial<Invoice>));
    expect(result).toEqual({ ok: false, problems: [{ field: "status", code: "notIssued" }] });
  });

  it("reports missing seller and buyer data instead of emitting an invalid document", () => {
    const result = buildUblEInvoice(
      input({ clientCity: "" }, { seller: { name: "Minta Béla e.v.", taxNumber: "" } })
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.problems).toEqual([
      { field: "seller.taxNumber", code: "missing" },
      { field: "seller.address", code: "missing" },
      { field: "buyer.address", code: "missing" },
    ]);
  });
});

describe("buildUblEInvoice — payment means and units", () => {
  it.each([
    ["cash", "10"],
    ["card", "48"],
    ["other", "1"],
  ] as const)("%s → UNCL 4461 code %s", (method, code) => {
    expect(extractTag(build({ paymentMethod: method }).xml, "PaymentMeansCode")).toBe(code);
  });

  it("transfer without a bank account falls back to 1 (BR-61 needs an account for 30)", () => {
    const { xml } = build({}, { seller: { ...seller, bankAccount: undefined } });
    expect(extractTag(xml, "PaymentMeansCode")).toBe("1");
    expect(xml).not.toContain("PayeeFinancialAccount");
  });

  it.each([
    [undefined, "H87"],
    ["db", "H87"],
    ["óra", "HUR"],
    ["nap", "DAY"],
    ["hó", "MON"],
    ["km", "KMT"],
    ["kg", "KGM"],
    ["m²", "MTK"],
    ["m2", "MTK"],
    ["alkalom", "C62"],
    ["valami", "C62"],
  ])("unit %s → UN/ECE Rec 20 %s", (unit, code) => {
    expect(toUneceUnitCode(unit)).toBe(code);
  });
});

describe("eInvoiceFilename", () => {
  it("is filesystem-safe and marks the format", () => {
    expect(eInvoiceFilename("INV/2026 001")).toBe("INV-2026-001.ubl.xml");
  });
});

// ── Golden samples ──────────────────────────────────────────────────────
// The XML for a few representative invoices is kept in __samples__/ so the
// official CEN/TC 434 EN 16931 schematron can check exactly these files
// (npm run validate:einvoice — needs network, not part of unit tests).
// Regenerate with: UPDATE_GOLDEN=1 npx jest lib/invoices/e-invoice/ubl.test.ts
const SAMPLES: Record<string, EInvoiceInput> = {
  "invoice-27-huf": input({ fulfillmentDate: "2026-05-30", lineItems: [
    makeLineItem({ id: "a", description: "Webfejlesztés", unit: "óra", quantity: 12, unitPrice: 15000 }),
    makeLineItem({ id: "b", description: "Tárhely", unit: "hó", quantity: 1, unitPrice: 4990, vatRate: 27 }),
  ] }),
  "invoice-aam": input(
    { lineItems: [makeLineItem({ description: "Tanácsadás", vatCategory: "AAM", vatRate: 0, unitPrice: 50000, quantity: 1 })] },
    { seller: { ...seller, taxNumber: "12345678-1-42" } }
  ),
  "invoice-eur-mixed": input({
    currency: "EUR",
    exchangeRate: 390.5,
    lineItems: [
      makeLineItem({ id: "a", description: "Licenc", unitPrice: 120.5, quantity: 3, vatRate: 27 }),
      makeLineItem({ id: "b", description: "Könyv", unitPrice: 20, quantity: 2, vatRate: 5 }),
    ],
  }),
  "invoice-fad": input({ lineItems: [makeLineItem({ description: "Építési munka", vatCategory: "FAD", vatRate: 0, unitPrice: 200000, quantity: 1 })] }),
  "invoice-intra-eu": input({
    clientName: "Beispiel GmbH",
    clientTaxNumber: undefined,
    clientEuVatNumber: "DE123456789",
    clientZipCode: "10115",
    clientCity: "Berlin",
    clientAddress: "Hauptstraße 1",
    clientCountry: "DE",
    lineItems: [makeLineItem({ description: "Új személygépkocsi", vatCategory: "KBAUK", vatRate: 0, unitPrice: 5000000, quantity: 1 })],
  }),
  "invoice-atk": input({ lineItems: [makeLineItem({ description: "Kártérítés", vatCategory: "ATK", vatRate: 0, unitPrice: 30000, quantity: 1 })] }),
  "invoice-advance": input({ documentType: "advance", paymentMethod: "cash" }),
  "invoice-modify": input(
    {
      documentType: "modify",
      modifiesInvoiceId: "inv-0",
      invoiceNumber: "INV-2026-00003",
      lineItems: [makeLineItem({ id: "a", quantity: -2 }), makeLineItem({ id: "b", quantity: 3 })],
    },
    { referencedInvoiceNumber: "INV-2026-00001" }
  ),
  "creditnote-storno": input(
    {
      documentType: "storno",
      originalInvoiceId: "inv-0",
      invoiceNumber: "INV-2026-00002",
      lineItems: [makeLineItem({ quantity: -2 })],
    },
    { referencedInvoiceNumber: "INV-2026-00001" }
  ),
};

function sampleXml(name: string): string {
  const result = buildUblEInvoice(SAMPLES[name]);
  if (!result.ok) throw new Error(`${name}: ${JSON.stringify(result.problems)}`);
  return result.xml;
}

describe("golden samples", () => {
  it.each(Object.keys(SAMPLES))("%s matches __samples__/", (name) => {
    const file = path.join(SAMPLES_DIR, `${name}.xml`);
    const xml = sampleXml(name);
    if (process.env.UPDATE_GOLDEN === "1") {
      fs.mkdirSync(SAMPLES_DIR, { recursive: true });
      fs.writeFileSync(file, xml, "utf8");
    }
    expect(fs.readFileSync(file, "utf8")).toBe(xml);
  });
});

// Full validation against the official OASIS UBL 2.1 XSD when libxml2's
// xmllint is on the machine — skipped, not faked, where it is absent (same
// convention as lib/invoices/tax-audit-export/build-xml.test.ts).
function hasXmllint(): boolean {
  try {
    execFileSync("xmllint", ["--version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

const describeWithXmllint = hasXmllint() ? describe : describe.skip;

describeWithXmllint("UBL 2.1 XSD validation (xmllint)", () => {
  it.each(Object.keys(SAMPLES))("%s is schema-valid", (name) => {
    const xml = sampleXml(name);
    const xsd = path.join(
      SCHEMA_DIR,
      xml.includes("<CreditNote ") ? "UBL-CreditNote-2.1.xsd" : "UBL-Invoice-2.1.xsd"
    );
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ubl-"));
    const file = path.join(dir, `${name}.xml`);
    fs.writeFileSync(file, xml, "utf8");
    try {
      execFileSync("xmllint", ["--noout", "--schema", xsd, file], { stdio: "pipe" });
    } catch (error) {
      const stderr = (error as { stderr?: Buffer }).stderr?.toString() ?? String(error);
      throw new Error(`XSD validation failed:\n${stderr}`);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
