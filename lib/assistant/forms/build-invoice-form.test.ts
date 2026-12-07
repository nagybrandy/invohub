import { buildInvoiceForm } from "@/lib/assistant/forms/build-invoice-form";

const base = {
  documentType: "invoice" as const,
  partner: { mode: "empty" } as const,
  company: { vatExempt: false, defaultPaymentTermDays: 15, defaultVatRate: 27, defaultPaymentMethod: "card", defaultCurrency: "EUR" } as any,
  today: "2026-12-07",
  missing: [] as string[],
};

describe("buildInvoiceForm prefill", () => {
  it("gives the card a server id, create mode and the whitelisted options", () => {
    const f = buildInvoiceForm(base);
    expect(f).toMatchObject({ type: "form", kind: "invoiceDraft", mode: "create", documentType: "invoice" });
    expect(f.formId).toMatch(/.+/);
    expect(buildInvoiceForm(base).formId).not.toBe(f.formId);
    expect(f.options.vat).toContain("TAM");
    expect(f.options.units).toContain("db");
  });

  it("prefills dates, method and currency: input, then account default, then fallback", () => {
    const f = buildInvoiceForm(base);
    expect(f.values).toMatchObject({ issueDate: "2026-12-07", dueDate: "2026-12-22", paymentMethod: "card", currency: "EUR" });
    expect(f.dueDateSource).toBe("account");
    const own = buildInvoiceForm({ ...base, input: { issueDate: "2026-12-01", dueInDays: 3, paymentMethod: "cash", currency: "HUF" } });
    expect(own.values).toMatchObject({ issueDate: "2026-12-01", dueDate: "2026-12-04", paymentMethod: "cash", currency: "HUF" });
    expect(own.dueDateSource).toBe("user");
    expect(buildInvoiceForm({ ...base, input: { dueDate: "2026-12-30" } }).values.dueDate).toBe("2026-12-30");
    const bare = buildInvoiceForm({ ...base, company: {} as any });
    expect(bare.values).toMatchObject({ dueDate: "2026-12-15", paymentMethod: "transfer", currency: "HUF" });
    expect(bare.dueDateSource).toBe("fallback");
    expect(buildInvoiceForm({ ...base, company: null }).dueDateSource).toBe("fallback");
  });

  it("keeps a company default currency selectable even if it is not in the list", () => {
    const f = buildInvoiceForm({ ...base, company: { defaultCurrency: "CHF" } as any });
    expect(f.options.currencies).toContain("CHF");
  });

  it("line items: model facts as prefill, one empty row otherwise", () => {
    expect(buildInvoiceForm(base).values.lineItems).toEqual([{ description: "", quantity: null, unit: "db", unitPrice: null, vat: "27" }]);
    const f = buildInvoiceForm({ ...base, input: { lineItems: [{ description: "Könyvelés", quantity: 2, unitPrice: 10000, vatRate: 5, unit: "óra" }, { description: "x", quantity: 1, unitPrice: 1 }] } });
    expect(f.values.lineItems).toEqual([
      { description: "Könyvelés", quantity: 2, unit: "óra", unitPrice: 10000, vat: "5" },
      { description: "x", quantity: 1, unit: "db", unitPrice: 1, vat: "27" },
    ]);
  });

  it("VAT per row: input, account default, AAM for an exempt company, otherwise empty (never guessed)", () => {
    const none = buildInvoiceForm({ ...base, company: { vatExempt: false } as any });
    expect(none.values.lineItems[0].vat).toBeNull();
    const exempt = buildInvoiceForm({ ...base, company: { vatExempt: true } as any, input: { lineItems: [{ description: "x", quantity: 1, unitPrice: 1, vatRate: 27 }] } });
    expect(exempt.values.lineItems[0].vat).toBe("AAM");
    expect(exempt.options).toMatchObject({ vat: ["AAM"], vatLocked: "AAM" });
  });

  it("carries the partner through and in update mode the draft id", () => {
    const partner = { mode: "saved", clientId: "c1", name: "N" } as const;
    expect(buildInvoiceForm({ ...base, partner }).values.partner).toEqual(partner);
    const u = buildInvoiceForm({ ...base, partner, mode: "update", draftId: "d1", documentType: "proforma" });
    expect(u).toMatchObject({ mode: "update", draftId: "d1", documentType: "proforma" });
  });
});

describe("newBuyerPartner", () => {
  const { newBuyerPartner } = jest.requireActual("@/lib/assistant/forms/build-invoice-form");
  it("defaults to a private person, company when told or when the name or tax number says so", () => {
    expect(newBuyerPartner({ clientName: "Nagy Bendegúz" })).toMatchObject({ mode: "new", clientType: "private", name: "Nagy Bendegúz" });
    expect(newBuyerPartner({ clientName: "Acme Kft." }).clientType).toBe("company");
    expect(newBuyerPartner({ clientName: "X", clientTaxNumber: "12345678-1-23" })).toMatchObject({ clientType: "company", taxNumber: "12345678-1-23" });
    expect(newBuyerPartner({ clientName: "X", clientType: "private_person", clientZipCode: "2100", clientCity: "Gödöllő", clientAddress: "Fő u. 1" })).toMatchObject({ clientType: "private", zipCode: "2100", city: "Gödöllő", address: "Fő u. 1", country: "HU" });
  });
});
