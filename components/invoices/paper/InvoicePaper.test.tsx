// Parity of the in-app paper with the PDF: both render the strings of
// buildDocumentContent() (lib/invoices/document-content.ts), so every printed
// field and value of that content must appear on the paper — for the HUF, AAM
// and EUR fixtures (the same matrix idea as lib/invoices/document-mandatory.test.ts).
import * as React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { makeInvoice, makeLineItem } from "@/__tests__/fixtures/invoices";
import { InvoicePaper } from "@/components/invoices/paper/InvoicePaper";
import { buildDocumentContent, type DocumentContent } from "@/lib/invoices/document-content";
import { DEFAULT_PDF_TEMPLATE } from "@/lib/invoices/pdf-template/defaults";
import type { Invoice } from "@/lib/invoices/types";

jest.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

const COMPANY = {
  name: "Kovács Anna e.v.",
  taxNumber: "66123456-1-33",
  address: "Bartók Béla út 21.",
  city: "Budapest",
  zipCode: "1114",
  country: "Magyarország",
  bankAccount: "11773016-11111018-00000000",
};
const BUYER = { address: "Minta utca 12.", city: "Budapest", zipCode: "1117", country: "Magyarország" };

function contentFor(invoice: Invoice): DocumentContent {
  return buildDocumentContent({ invoice, company: COMPANY, buyer: BUYER, template: DEFAULT_PDF_TEMPLATE });
}

/** Every string the document prints, taken from the content the PDF renderer also uses. */
function printedStrings(c: DocumentContent): string[] {
  const out: string[] = [c.title, c.number, c.footerText, c.footerAttribution, c.due.label, c.due.value];
  if (c.statusChip) out.push(c.statusChip);
  if (c.referenceText) out.push(c.referenceText);
  if (c.issuer) out.push(c.issuer.name, c.issuer.address);
  if (c.issuer?.taxNumber) out.push(c.issuer.taxNumber);
  for (const cell of c.metaCells) out.push(cell.label, cell.value);
  if (c.seller) out.push(c.seller.title, c.seller.name, ...c.seller.lines);
  out.push(c.buyer.title, c.buyer.name, ...c.buyer.lines);
  out.push(...c.columnLabels);
  for (const row of c.rows) {
    out.push(row.description, row.quantity, row.unitPrice, row.net, row.vat, row.total);
    if (row.note) out.push(row.note);
  }
  out.push(c.vatSummary.caption, ...c.vatSummary.header, ...c.vatSummary.rows.flat());
  for (const r of c.totalsRows) out.push(r.label, r.value);
  if (c.payment) {
    out.push(c.payment.caption);
    for (const cell of c.payment.cells) out.push(cell.label, cell.value);
  }
  out.push(...c.exemptionReasons);
  if (c.notes) out.push(c.notesLabel, c.notes);
  return out.filter((s) => s.trim().length > 0);
}

function textOf(node: TestRenderer.ReactTestRendererJSON | TestRenderer.ReactTestRendererJSON[] | null): string[] {
  if (!node) return [];
  if (Array.isArray(node)) return node.flatMap(textOf);
  return (node.children ?? []).flatMap((child) => (typeof child === "string" ? [child] : textOf(child)));
}

function renderTexts(content: DocumentContent): string[] {
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(<InvoicePaper content={content} lineIds={content.rows.map((_, i) => `l${i}`)} />);
  });
  return textOf(tree.toJSON());
}

const FIXTURES: Record<string, Invoice> = {
  HUF: makeInvoice({
    lineItems: [makeLineItem({ id: "a", description: "Tanácsadás" }), makeLineItem({ id: "b", description: "Utazás", comment: "Budapest–Győr" })],
    notes: "Köszönjük a bizalmat!",
  }),
  AAM: makeInvoice({
    lineItems: [makeLineItem({ id: "a", description: "Szolgáltatás", vatRate: 0, vatCategory: "AAM" })],
    notes: undefined,
  }),
  EUR: makeInvoice({
    currency: "EUR",
    exchangeRate: 392.5,
    language: "en",
    lineItems: [makeLineItem({ id: "a", description: "Consulting", unitPrice: 100 })],
  }),
};

describe("InvoicePaper — parity with the PDF content", () => {
  for (const [name, invoice] of Object.entries(FIXTURES)) {
    it(`renders every printed field and value for ${name}`, () => {
      const content = contentFor(invoice);
      const shown = renderTexts(content);
      const joined = shown.join("\u0000");
      for (const expected of printedStrings(content)) {
        expect(joined).toContain(expected);
      }
    });
  }

  it("AAM keeps the exemption text and the AAM VAT column of the PDF", () => {
    const content = contentFor(FIXTURES.AAM);
    expect(content.exemptionReasons.length).toBeGreaterThan(0);
    const joined = renderTexts(content).join("\u0000");
    expect(joined).toContain("AAM");
    expect(joined).toContain(content.exemptionReasons[0]);
  });

  it("EUR shows the exchange rate cell and the VAT in forint row", () => {
    const content = contentFor(FIXTURES.EUR);
    expect(content.metaCells.some((c) => c.label === content.labels.exchangeRate)).toBe(true);
    expect(content.totalsRows.some((r) => r.label === content.labels.vatInHuf)).toBe(true);
    const joined = renderTexts(content).join("\u0000");
    expect(joined).toContain(content.labels.vatInHuf);
  });
});
