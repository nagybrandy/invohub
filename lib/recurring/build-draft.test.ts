import { buildDraftInvoice, snapshotLines, stripFulfillmentNote } from "@/lib/recurring/build-draft";
import { makeLineItem } from "@/__tests__/fixtures/invoices";

const template = {
  clientName: "Old snapshot name",
  documentType: "invoice",
  currency: "EUR",
  language: "en",
  paymentMethod: "transfer",
  paymentTermDays: 12,
  notes: "Thanks\nTeljesítés: 2026-01-01",
  lineItems: snapshotLines([makeLineItem({ id: "src-line", description: "Retainer", unit: "hó" })]),
};
const client = {
  id: "c1",
  name: "Live Name Kft.",
  taxNumber: "12345678-1-23",
  euVatNumber: null,
  address: "Fő u. 1",
  city: "Budapest",
  zipCode: "1011",
  country: "HU",
};
const now = new Date("2027-02-15T04:00:00.000Z");

describe("buildDraftInvoice", () => {
  const draft = buildDraftInvoice(template, client, "2027-02-15", now);

  it("is a draft with no number, exchange rate or teljesítés date", () => {
    expect(draft.status).toBe("draft");
    expect(draft.invoiceNumber).toBe("");
    expect(draft.exchangeRate).toBeUndefined();
    expect(draft.fulfillmentDate).toBeUndefined();
  });

  it("carries none of the source-only fields", () => {
    for (const key of [
      "originalInvoiceId", "modifiesInvoiceId", "modificationIndex", "convertedFromInvoiceId",
      "paidAt", "paidAmount", "navStatus", "partnerAutoSave",
    ] as const) {
      expect(draft[key]).toBeUndefined();
    }
    expect(draft).not.toHaveProperty("paymentLink");
    expect(draft).not.toHaveProperty("issuedAt");
    expect(draft).not.toHaveProperty("pdfTemplateSnapshot");
    expect(draft.documentType).toBe("invoice");
  });

  it("takes partner data live, not from the template snapshot", () => {
    expect(draft.clientName).toBe("Live Name Kft.");
    expect(draft.clientId).toBe("c1");
    expect(draft.clientCity).toBe("Budapest");
    expect(draft.clientEuVatNumber).toBeUndefined();
  });

  it("copies lines with fresh ids, plus currency, language, payment method", () => {
    expect(draft.lineItems).toHaveLength(1);
    expect(draft.lineItems[0].id).not.toBe("src-line");
    expect(draft.lineItems[0]).toMatchObject({ description: "Retainer", unit: "hó", vatRate: 27 });
    expect(draft.currency).toBe("EUR");
    expect(draft.language).toBe("en");
    expect(draft.paymentMethod).toBe("transfer");
  });

  it("dueDate = issueDate + payment term; legacy teljesítés note line is dropped", () => {
    expect(draft.issueDate).toBe("2027-02-15");
    expect(draft.dueDate).toBe("2027-02-27");
    expect(draft.notes).toBe("Thanks");
  });
});

describe("stripFulfillmentNote", () => {
  it("returns null when only the teljesítés line was there", () => {
    expect(stripFulfillmentNote("Teljesítés: 2026-01-01")).toBeNull();
    expect(stripFulfillmentNote(null)).toBeNull();
  });
});
