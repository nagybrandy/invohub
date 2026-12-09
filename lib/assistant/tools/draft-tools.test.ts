const mockCreate = jest.fn();
const mockUpdate = jest.fn();
const mockGetInvoice = jest.fn();
const mockGetClient = jest.fn();
const mockListClients = jest.fn();
const mockListProducts = jest.fn();
const mockGetCompany = jest.fn();

jest.mock("@/db", () => ({ db: {} }));
jest.mock("@/lib/invoices/create-from-payload", () => ({
  ...jest.requireActual("@/lib/invoices/create-from-payload"),
  createInvoiceFromPayload: (...a: unknown[]) => mockCreate(...a),
  updateDraftInvoiceFromPayload: (...a: unknown[]) => mockUpdate(...a),
}));
jest.mock("@/lib/invoices/service", () => ({
  getInvoiceById: (...a: unknown[]) => mockGetInvoice(...a),
  listInvoices: jest.fn(),
}));
jest.mock("@/lib/clients/service", () => ({
  getClientById: (...a: unknown[]) => mockGetClient(...a),
  listClients: (...a: unknown[]) => mockListClients(...a),
}));
jest.mock("@/lib/products/service", () => ({ listProducts: (...a: unknown[]) => mockListProducts(...a) }));
jest.mock("@/lib/companies/service", () => ({ getCompanyByUserId: (...a: unknown[]) => mockGetCompany(...a) }));
jest.mock("@/lib/dashboard/summary", () => ({ getDashboardSummaryFromDb: jest.fn() }));
jest.mock("@/lib/company/search", () => ({ searchHungarianCompanies: jest.fn() }));

import { getTool } from "@/lib/assistant/registry";

const ctx = { userId: "acc-1" };
const create = () => getTool("create_invoice_draft")!;
const update = () => getTool("update_invoice_draft")!;

const digital = { id: "c1", name: "DigitalConto Kft.", taxNumber: "12345678-1-23", zipCode: "1051", city: "Budapest", address: "Váci u. 1.", country: "HU" };
const line = { description: "Könyvelési díj", quantity: 1, unitPrice: 50000, vatRate: 27 };

function savedInvoice(over: Record<string, unknown> = {}) {
  return {
    id: "inv-1", documentType: "invoice", status: "draft", clientName: "DigitalConto Kft.", currency: "HUF",
    issueDate: "2026-12-04", dueDate: "2026-12-12",
    lineItems: [{ id: "l1", description: "Könyvelési díj", quantity: 1, unitPrice: 50000, vatRate: 27, vatCategory: "normal" }],
    ...over,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockGetCompany.mockResolvedValue({ vatExempt: false, defaultPaymentTermDays: 8 });
  mockListClients.mockResolvedValue([digital]);
  mockGetClient.mockResolvedValue(digital);
  mockCreate.mockResolvedValue(savedInvoice());
});

describe("create_invoice_draft: input validation", () => {
  it("is a draft-level tool", () => {
    expect(create().level).toBe("draft");
    expect(update().level).toBe("draft");
  });

  it("rejects anything that could finalize, send or touch NAV, at any depth", () => {
    for (const extra of [{ status: "sent" }, { submitToNav: true }, { sendEmail: true }, { invoiceNumber: "X-1" }, { emailTo: "a@b.hu" }, { userId: "v" }, { vatCategory: "AAM" }]) {
      expect(create().parse({ clientId: "c1", lineItems: [line], ...extra }).ok).toBe(false);
    }
    expect(create().parse({ clientId: "c1", lineItems: [{ ...line, vatCategory: "AAM" }] }).ok).toBe(false);
    expect(create().parse({ clientId: "c1", lineItems: [{ ...line, vatExemptionReason: "x" }] }).ok).toBe(false);
  });

  it("only allows invoice, proforma and advance documents", () => {
    for (const documentType of ["invoice", "proforma", "advance"]) {
      expect(create().parse({ documentType, clientId: "c1" }).ok).toBe(true);
    }
    for (const documentType of ["storno", "modify", "receipt"]) {
      expect(create().parse({ documentType, clientId: "c1" }).ok).toBe(false);
    }
  });

  it("rejects bad numbers and dates", () => {
    expect(create().parse({ clientId: "c1", lineItems: [{ ...line, quantity: "1" }] }).ok).toBe(false);
    expect(create().parse({ clientId: "c1", lineItems: [{ ...line, vatRate: 13 }] }).ok).toBe(false);
    expect(create().parse({ clientId: "c1", dueDate: "tomorrow" }).ok).toBe(false);
    expect(create().parse({ clientId: "c1", dueInDays: 9999 }).ok).toBe(false);
  });
});

describe("create_invoice_draft: asks back instead of guessing", () => {
  it("asks for the items when none were given (digitalconto, 8 days, no item)", async () => {
    const out = (await create().execute({ clientName: "digitalconto", dueInDays: 8 }, ctx)) as any;
    expect(out).toMatchObject({ status: "needs_info", form: "shown" });
    expect(out.card.missing).toEqual(["lineItems"]);
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it("asks for the VAT rate of a line when the company is not VAT exempt and none was given", async () => {
    const out = (await create().execute({ clientId: "c1", lineItems: [{ description: "x", quantity: 1, unitPrice: 10 }] }, ctx)) as any;
    expect(out).toMatchObject({ status: "needs_info", form: "shown" });
    expect(out.card.missing).toEqual(["lineItems[0].vat"]);
    expect(out.card.values.lineItems[0].vat).toBeNull();
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it("does not ask for VAT when the company is VAT exempt (the service picks AAM)", async () => {
    mockGetCompany.mockResolvedValue({ vatExempt: true, defaultPaymentTermDays: 8 });
    const out = (await create().execute({ clientId: "c1", lineItems: [{ description: "x", quantity: 1, unitPrice: 10 }] }, ctx)) as any;
    expect(out.status).toBe("created");
  });

  it("asks for the tax number when the partner is unknown", async () => {
    mockListClients.mockResolvedValue([]);
    const out = (await create().execute({ clientName: "Ismeretlen Kft.", lineItems: [line] }, ctx)) as any;
    expect(out).toMatchObject({ status: "needs_info", form: "shown" });
    expect(out.card.values.partner).toMatchObject({ mode: "new", clientType: "company", name: "Ismeretlen Kft." });
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it("asks which partner when several match, with a choice card of ids the server resolved", async () => {
    mockListClients.mockResolvedValue([
      { id: "n1", name: "Nagy Péter EV", city: "Győr" },
      { id: "n2", name: "Nagy és Társa Bt.", city: "Pécs" },
    ]);
    const out = (await create().execute({ clientName: "Nagy", lineItems: [line] }, ctx)) as any;
    expect(out.status).toBe("needs_choice");
    expect(out.card).toMatchObject({ type: "choice", kind: "partner" });
    expect(out.card.options.map((o: any) => o.id)).toEqual(["n1", "n2"]);
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it("an exact name match wins over a partial one", async () => {
    mockListClients.mockResolvedValue([{ id: "n1", name: "Nagy" }, { id: "n2", name: "Nagy és Társa Bt." }]);
    mockGetClient.mockResolvedValue({ id: "n1", name: "Nagy" });
    const out = (await create().execute({ clientName: "nagy", lineItems: [line] }, ctx)) as any;
    expect(out.status).toBe("created");
  });
});

describe("create_invoice_draft: a new private-person buyer (no tax number)", () => {
  const gödöllő = { clientZipCode: "2100", clientCity: "Gödöllő", clientAddress: "Szent János utca 14/b" };

  it("creates the draft from name + address, with no tax number and no partner-create step", async () => {
    mockListClients.mockResolvedValue([]);
    const out = (await create().execute(
      { clientName: "Nagy Bendegúz", clientType: "private_person", ...gödöllő, lineItems: [line] },
      ctx,
    )) as any;
    expect(out.status).toBe("created");
    const [, body] = mockCreate.mock.calls[0];
    expect(body).toMatchObject({
      status: "draft",
      clientName: "Nagy Bendegúz",
      clientZipCode: "2100",
      clientCity: "Gödöllő",
      clientAddress: "Szent János utca 14/b",
      clientCountry: "HU",
    });
    expect(body.clientTaxNumber).toBeUndefined();
  });

  it("asks for the address (all parts at once) when a private buyer has none", async () => {
    mockListClients.mockResolvedValue([]);
    const out = (await create().execute(
      { clientName: "Nagy Bendegúz", clientType: "private_person", lineItems: [line] },
      ctx,
    )) as any;
    expect(out).toMatchObject({ status: "needs_info", form: "shown" });
    expect(out.card.missing).toEqual(expect.arrayContaining(["partner.zipCode", "partner.city", "partner.address"]));
    expect(out.card.missing).not.toContain("partner.taxNumber");
    expect(out.card.values.partner).toMatchObject({ mode: "new", clientType: "private", name: "Nagy Bendegúz" });
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it("refuses a tax number on a private person (it would change how NAV sees the buyer)", async () => {
    mockListClients.mockResolvedValue([]);
    const out = (await create().execute(
      { clientName: "Nagy Bendegúz", clientType: "private_person", clientTaxNumber: "12345678-1-23", ...gödöllő, lineItems: [line] },
      ctx,
    )) as any;
    expect(out.status).toBe("error");
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it("still needs a tax number for a new company, and says how to mark a private person", async () => {
    mockListClients.mockResolvedValue([]);
    const out = (await create().execute(
      { clientName: "Ismeretlen Kft.", clientType: "company", ...gödöllő, lineItems: [line] },
      ctx,
    )) as any;
    expect(out).toMatchObject({ status: "needs_info", form: "shown" });
    expect(out.card.missing).toEqual(["partner.taxNumber"]);
    expect(out.card.values.partner).toMatchObject({ clientType: "company", zipCode: "2100" });
  });

  it("reports every missing fact in one answer so the user is asked once", async () => {
    mockListClients.mockResolvedValue([]);
    mockGetCompany.mockResolvedValue({ vatExempt: false, defaultPaymentTermDays: null });
    const out = (await create().execute({ clientName: "Nagy Bendegúz", clientType: "private_person" }, ctx)) as any;
    expect(out.status).toBe("needs_info");
    expect(out.card.missing).toEqual(expect.arrayContaining(["partner.address", "lineItems", "dueDate"]));
    // One form for everything: the model is told not to list the fields.
    expect(out.hint).toMatch(/ONE short sentence/);
    expect(out.missing).toBeUndefined();
  });

  it("a saved partner is still used as-is, whatever clientType says", async () => {
    const out = (await create().execute({ clientName: "DigitalConto Kft.", clientType: "private_person", lineItems: [line] }, ctx)) as any;
    expect(out.status).toBe("created");
    expect(mockCreate.mock.calls[0][1]).toMatchObject({ clientTaxNumber: "12345678-1-23", clientCity: "Budapest" });
  });
});

describe("create_invoice_draft: due date is prefilled and flagged, not silently assumed", () => {
  it("shows the form with issue + 8 days (flagged fallback) when no dueDate, dueInDays or company default exist", async () => {
    mockGetCompany.mockResolvedValue({ vatExempt: false });
    const out = (await create().execute({ clientId: "c1", lineItems: [line], issueDate: "2026-12-04" }, ctx)) as any;
    expect(out).toMatchObject({ status: "needs_info", form: "shown" });
    expect(out.card).toMatchObject({ type: "form", dueDateSource: "fallback", missing: ["dueDate"] });
    expect(out.card.values.dueDate).toBe("2026-12-12");
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it("uses the company's own default payment term when set", async () => {
    await create().execute({ clientId: "c1", lineItems: [line], issueDate: "2026-12-04" }, ctx);
    expect(mockCreate.mock.calls[0][1].dueDate).toBe("2026-12-12");
  });

  it("an explicit dueDate or dueInDays wins over the company default", async () => {
    await create().execute({ clientId: "c1", lineItems: [line], issueDate: "2026-12-04", dueDate: "2026-12-30" }, ctx);
    await create().execute({ clientId: "c1", lineItems: [line], issueDate: "2026-12-04", dueInDays: 3 }, ctx);
    expect(mockCreate.mock.calls.map((c) => c[1].dueDate)).toEqual(["2026-12-30", "2026-12-07"]);
  });
});

describe("create_invoice_draft: the form card", () => {
  it("a saved partner is prefilled, with model-given line facts as editable prefill", async () => {
    mockGetCompany.mockResolvedValue({ vatExempt: false, defaultPaymentTermDays: 8, defaultVatRate: null });
    const out = (await create().execute({ clientName: "digitalconto", lineItems: [{ description: "Díj", quantity: 1, unitPrice: 100 }] }, ctx)) as any;
    expect(out.card.values.partner).toMatchObject({ mode: "saved", clientId: "c1", name: "DigitalConto Kft." });
    expect(out.card.values.lineItems[0]).toMatchObject({ description: "Díj", quantity: 1, unitPrice: 100, vat: null });
    expect(out.card.dueDateSource).toBe("account");
    expect(out.card.mode).toBe("create");
  });

  it("several matching partners go into the form's partner section (candidates) when other facts are missing", async () => {
    mockListClients.mockResolvedValue([{ id: "n1", name: "Nagy Péter EV" }, { id: "n2", name: "Nagy és Társa Bt." }]);
    const out = (await create().execute({ clientName: "Nagy" }, ctx)) as any;
    expect(out).toMatchObject({ status: "needs_info", form: "shown" });
    expect(out.card.type).toBe("form");
    expect(out.card.values.partner.mode).toBe("candidates");
    expect(out.card.values.partner.options.map((o: any) => o.id)).toEqual(["n1", "n2"]);
  });

  it("with an unknown name and nothing else it still opens a form for a new buyer", async () => {
    mockListClients.mockResolvedValue([]);
    const out = (await create().execute({ clientName: "Nagy Bendegúz" }, ctx)) as any;
    expect(out.status).toBe("needs_info");
    expect(out.card.values.partner).toMatchObject({ mode: "new", clientType: "private", name: "Nagy Bendegúz" });
    expect(out.card.values.lineItems).toHaveLength(1);
  });

  it("creates the draft straight away when nothing is missing", async () => {
    const out = (await create().execute({ clientId: "c1", lineItems: [line] }, ctx)) as any;
    expect(out.status).toBe("created");
    expect(out.card.type).toBe("draft");
  });
});

describe("update_invoice_draft: the form card", () => {
  it("opens an update form for the draft when the new lines lack a VAT rate", async () => {
    mockGetInvoice.mockResolvedValue(savedInvoice());
    const out = (await update().execute({ id: "inv-1", lineItems: [{ description: "x", quantity: 1, unitPrice: 5 }] }, ctx)) as any;
    expect(out).toMatchObject({ status: "needs_info", form: "shown" });
    expect(out.card).toMatchObject({ type: "form", mode: "update", draftId: "inv-1" });
    expect(out.card.values.lineItems[0].vat).toBeNull();
    expect(mockUpdate).not.toHaveBeenCalled();
  });
});

describe("get_invoice", () => {
  it("is read-level, scoped to the account, and returns lines, partner and status", async () => {
    const tool = getTool("get_invoice")!;
    expect(tool.level).toBe("read");
    mockGetInvoice.mockResolvedValue({
      ...savedInvoice({ invoiceNumber: "2026-7", status: "unpaid", clientTaxNumber: "12345678-1-23", notes: "private note" }),
      clientCity: "Budapest",
    });
    const out = (await tool.execute({ id: "inv-1" }, ctx)) as any;
    expect(mockGetInvoice).toHaveBeenCalledWith("acc-1", "inv-1");
    expect(out.invoice).toMatchObject({
      id: "inv-1", invoiceNumber: "2026-7", status: "unpaid", clientName: "DigitalConto Kft.", gross: 63500, currency: "HUF",
      lineItems: [{ description: "Könyvelési díj", quantity: 1, unitPrice: 50000, vatRate: 27 }],
    });
    expect(JSON.stringify(out)).not.toContain("private note");
  });

  it("answers not_found for another account's id, and rejects extra fields", async () => {
    mockGetInvoice.mockResolvedValue(null);
    expect(((await getTool("get_invoice")!.execute({ id: "x" }, ctx)) as any).status).toBe("not_found");
    expect(getTool("get_invoice")!.parse({ id: "x", userId: "y" }).ok).toBe(false);
  });
});

describe("create_invoice_draft: creates through the existing service", () => {
  it("builds a DRAFT with the partner snapshot from the saved partner, due date from days, and no NAV/email flags", async () => {
    mockGetClient.mockResolvedValue(digital);
    const out = (await create().execute(
      { clientId: "c1", lineItems: [line], issueDate: "2026-12-04", dueInDays: 8 },
      ctx,
    )) as any;
    expect(mockGetClient).toHaveBeenCalledWith("acc-1", "c1");
    const [userId, body] = mockCreate.mock.calls[0];
    expect(userId).toBe("acc-1");
    expect(body).toMatchObject({
      status: "draft",
      documentType: "invoice",
      clientName: "DigitalConto Kft.",
      clientTaxNumber: "12345678-1-23",
      clientCity: "Budapest",
      issueDate: "2026-12-04",
      dueDate: "2026-12-12",
    });
    expect(body.submitToNav).toBeUndefined();
    expect(body.sendEmail).toBeUndefined();
    expect(body.lineItems[0]).toEqual({ description: "Könyvelési díj", quantity: 1, unitPrice: 50000, vatRate: 27 });
    expect(out.status).toBe("created");
    expect(out.card).toMatchObject({ type: "draft", id: "inv-1", documentType: "invoice", gross: 63500, dueDate: "2026-12-12" });
  });

  it("creates a proforma and an advance invoice as drafts too", async () => {
    mockGetClient.mockResolvedValue(digital);
    await create().execute({ documentType: "proforma", clientId: "c1", lineItems: [line] }, ctx);
    await create().execute({ documentType: "advance", clientId: "c1", lineItems: [line] }, ctx);
    expect(mockCreate.mock.calls.map((c) => [c[1].documentType, c[1].status])).toEqual([["proforma", "draft"], ["advance", "draft"]]);
  });

  it("reports a partner id that is not this account's as an error and creates nothing", async () => {
    mockGetClient.mockResolvedValue(null);
    const out = (await create().execute({ clientId: "someone-elses", lineItems: [line] }, ctx)) as any;
    expect(out.status).toBe("error");
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it("returns a service validation error to the model as data", async () => {
    mockGetClient.mockResolvedValue(digital);
    mockCreate.mockRejectedValue(new Error("lineItems[0].unitPrice must be a number."));
    const out = (await create().execute({ clientId: "c1", lineItems: [line] }, ctx)) as any;
    expect(out).toMatchObject({ status: "invalid" });
  });
});

describe("update_invoice_draft", () => {
  it("rejects status, numbering, NAV and unknown fields", () => {
    for (const extra of [{ status: "sent" }, { invoiceNumber: "1" }, { submitToNav: true }, { documentType: "invoice" }]) {
      expect(update().parse({ id: "inv-1", ...extra }).ok).toBe(false);
    }
    expect(update().parse({}).ok).toBe(false);
  });

  it("refuses a missing or non-draft invoice and never calls the update service", async () => {
    mockGetInvoice.mockResolvedValueOnce(null);
    expect(((await update().execute({ id: "x" }, ctx)) as any).status).toBe("not_found");
    mockGetInvoice.mockResolvedValueOnce(savedInvoice({ status: "sent" }));
    expect(((await update().execute({ id: "inv-1", notes: "n" }, ctx)) as any).status).toBe("not_draft");
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it("merges changes onto the existing draft and keeps it a draft", async () => {
    mockGetInvoice.mockResolvedValue(savedInvoice());
    mockUpdate.mockResolvedValue({ ok: true, invoice: savedInvoice({ dueDate: "2026-12-14" }) });
    const out = (await update().execute({ id: "inv-1", dueInDays: 10 }, ctx)) as any;
    expect(mockGetInvoice).toHaveBeenCalledWith("acc-1", "inv-1");
    const [userId, id, body] = mockUpdate.mock.calls[0];
    expect([userId, id]).toEqual(["acc-1", "inv-1"]);
    expect(body.status).toBeUndefined();
    expect(body.clientName).toBe("DigitalConto Kft.");
    expect(body.dueDate).toBe("2026-12-14");
    expect(body.lineItems[0]).toMatchObject({ description: "Könyvelési díj", vatCategory: "normal" });
    expect(out.status).toBe("updated");
    expect(out.card.type).toBe("draft");
  });

  it("maps a service refusal to a status", async () => {
    mockGetInvoice.mockResolvedValue(savedInvoice());
    mockUpdate.mockResolvedValue({ ok: false, reason: "not_draft" });
    expect(((await update().execute({ id: "inv-1", notes: "n" }, ctx)) as any).status).toBe("not_draft");
  });
});

describe("find_partner / find_product choice cards", () => {
  it("find_partner returns a choice card when several partners match", async () => {
    mockListClients.mockResolvedValue([{ id: "n1", name: "Nagy A" }, { id: "n2", name: "Nagy B" }]);
    const out = (await getTool("find_partner")!.execute({ query: "nagy" }, ctx)) as any;
    expect(out.card).toMatchObject({ type: "choice", kind: "partner" });
    expect(out.card.options).toHaveLength(2);
  });

  it("find_partner has no card for a single match", async () => {
    const out = (await getTool("find_partner")!.execute({ query: "digital" }, ctx)) as any;
    expect(out.card).toBeUndefined();
  });

  it("find_product is read-level, scoped, and offers a choice card on ambiguity", async () => {
    mockListProducts.mockResolvedValue([
      { id: "p1", name: "Könyvelés alap", unitPrice: 50000, vatRate: 27, unit: "hó", currency: "HUF" },
      { id: "p2", name: "Könyvelés plusz", unitPrice: 90000, vatRate: 27, unit: "hó", currency: "HUF" },
    ]);
    const tool = getTool("find_product")!;
    expect(tool.level).toBe("read");
    const out = (await tool.execute({ query: "konyveles" }, ctx)) as any;
    expect(mockListProducts).toHaveBeenCalledWith("acc-1");
    expect(out.products).toHaveLength(2);
    expect(out.card).toMatchObject({ type: "choice", kind: "product" });
  });
});
