const mock_listInvoices = jest.fn();
const mock_getInvoiceById = jest.fn();
const mock_listClients = jest.fn();
const mock_getDashboardSummaryFromDb = jest.fn();
const mock_getCompanyByUserId = jest.fn();
const mock_searchHungarianCompanies = jest.fn();

jest.mock("@/db", () => ({ db: {} }));
jest.mock("@/lib/invoices/service", () => ({
  listInvoices: (...a: unknown[]) => mock_listInvoices(...a),
  getInvoiceById: (...a: unknown[]) => mock_getInvoiceById(...a),
}));
jest.mock("@/lib/clients/service", () => ({ listClients: (...a: unknown[]) => mock_listClients(...a) }));
jest.mock("@/lib/dashboard/summary", () => ({
  getDashboardSummaryFromDb: (...a: unknown[]) => mock_getDashboardSummaryFromDb(...a),
}));
jest.mock("@/lib/companies/service", () => ({ getCompanyByUserId: (...a: unknown[]) => mock_getCompanyByUserId(...a) }));
jest.mock("@/lib/company/search", () => ({
  searchHungarianCompanies: (...a: unknown[]) => mock_searchHungarianCompanies(...a),
}));

import { getTool } from "@/lib/assistant/registry";

const ctx = { userId: "acc-1" };

beforeEach(() => jest.clearAllMocks());

describe("list_invoices", () => {
  it("scopes to the session account and returns a compact projection", async () => {
    mock_listInvoices.mockResolvedValue({
      total: 1,
      invoices: [
        {
          id: "i1",
          invoiceNumber: "2026-1",
          documentType: "invoice",
          clientName: "DigitalConto Kft.",
          status: "unpaid",
          issueDate: "2026-11-01",
          dueDate: "2026-11-09",
          currency: "HUF",
          notes: "secret note",
          lineItems: [{ description: "Könyvelés", quantity: 1, unitPrice: 50000, vatRate: 27, vatCategory: "normal" }],
        },
      ],
    });
    const out = (await getTool("list_invoices")!.execute({ status: "unpaid", search: "digital", limit: 5 }, ctx)) as any;
    expect(mock_listInvoices).toHaveBeenCalledWith(
      "acc-1",
      expect.objectContaining({ status: "unpaid", search: "digital", limit: 5 }),
    );
    expect(out.total).toBe(1);
    expect(out.invoices[0]).toMatchObject({ id: "i1", clientName: "DigitalConto Kft.", gross: 63500, status: "unpaid" });
    expect(JSON.stringify(out)).not.toContain("secret note");
  });

  it("caps the limit", async () => {
    mock_listInvoices.mockResolvedValue({ total: 0, invoices: [] });
    await getTool("list_invoices")!.execute({ limit: 500 }, ctx);
    expect(mock_listInvoices.mock.calls[0][1].limit).toBeLessThanOrEqual(20);
  });
});

describe("unpaid_summary", () => {
  it("returns outstanding and overdue totals for the account", async () => {
    mock_getDashboardSummaryFromDb.mockResolvedValue({
      outstanding: 100,
      overdueTotal: 40,
      overdueCount: 2,
      oldestOverdueDays: 9,
      revenue: 1,
    });
    const out = await getTool("unpaid_summary")!.execute({}, ctx);
    expect(mock_getDashboardSummaryFromDb).toHaveBeenCalledWith("acc-1");
    expect(out).toMatchObject({ outstanding: 100, overdue: 40, overdueCount: 2, oldestOverdueDays: 9, currency: "HUF" });
  });

  it("attaches a server-built summary card and tells the model not to repeat it", async () => {
    mock_getDashboardSummaryFromDb.mockResolvedValue({ outstanding: 100, overdueTotal: 40, overdueCount: 2, oldestOverdueDays: 9 });
    const out = (await getTool("unpaid_summary")!.execute({}, ctx)) as any;
    expect(out.card).toEqual({ type: "unpaidSummary", outstanding: 100, overdue: 40, overdueCount: 2, oldestOverdueDays: 9, currency: "HUF" });
    expect(out.hint).toMatch(/A card with these rows is shown\. Summarise in 1-2 sentences; do not repeat the rows\./);
  });
});

describe("list_invoices result card", () => {
  const inv = (i: number, extra: Record<string, unknown> = {}) => ({
    id: `i${i}`,
    invoiceNumber: `2026-${i}`,
    documentType: "invoice",
    clientName: `Partner ${i}`,
    status: "unpaid",
    issueDate: "2026-11-01",
    dueDate: "2026-11-09",
    currency: "HUF",
    lineItems: [{ description: "x", quantity: 1, unitPrice: 1000, vatRate: 27, vatCategory: "normal" }],
    ...extra,
  });

  it("shows at most 8 rows with the total, and keeps the model's view plus a hint", async () => {
    mock_listInvoices.mockResolvedValue({ total: 12, invoices: Array.from({ length: 10 }, (_, i) => inv(i + 1)) });
    const out = (await getTool("list_invoices")!.execute({}, ctx)) as any;
    expect(out.invoices).toHaveLength(10);
    expect(out.hint).toMatch(/A card with these rows is shown/);
    expect(out.card.type).toBe("invoiceList");
    expect(out.card.total).toBe(12);
    expect(out.card.rows).toHaveLength(8);
    expect(out.card.rows[0]).toEqual({
      id: "i1",
      number: "2026-1",
      documentType: "invoice",
      clientName: "Partner 1",
      dueDate: "2026-11-09",
      gross: 1270,
      currency: "HUF",
      status: "unpaid",
    });
  });

  it("a draft row has no number; no card when nothing was found", async () => {
    mock_listInvoices.mockResolvedValue({ total: 1, invoices: [inv(1, { status: "draft", invoiceNumber: null })] });
    const one = (await getTool("list_invoices")!.execute({}, ctx)) as any;
    expect(one.card.rows[0].number).toBeNull();
    mock_listInvoices.mockResolvedValue({ total: 0, invoices: [] });
    const none = (await getTool("list_invoices")!.execute({}, ctx)) as any;
    expect(none.card).toBeUndefined();
    expect(none.hint).toBeUndefined();
  });
});

describe("get_invoice result card", () => {
  const line = (i: number) => ({ description: `Tétel ${i}`, quantity: 1, unitPrice: 1000, vatRate: 27, vatCategory: "normal", unit: "db" });
  const invoice = (extra: Record<string, unknown> = {}) => ({
    id: "i1",
    invoiceNumber: "2026-7",
    documentType: "invoice",
    status: "partially_paid",
    clientName: "Alfa Kft.",
    clientTaxNumber: "12345678-2-41",
    clientCity: "Budapest",
    issueDate: "2026-11-01",
    dueDate: "2099-11-09",
    currency: "HUF",
    paidAmount: 500,
    notes: "belső megjegyzés",
    lineItems: [line(1), line(2)],
    ...extra,
  });

  it("builds an invoice card next to the model's data, with a hint", async () => {
    mock_getInvoiceById.mockResolvedValue(invoice());
    const out = (await getTool("get_invoice")!.execute({ id: "i1" }, ctx)) as any;
    expect(out.invoice.id).toBe("i1");
    expect(out.hint).toMatch(/A card .* is shown/);
    expect(out.card).toEqual({
      type: "invoice",
      id: "i1",
      number: "2026-7",
      documentType: "invoice",
      clientName: "Alfa Kft.",
      issueDate: "2026-11-01",
      dueDate: "2099-11-09",
      gross: 2540,
      paidAmount: 500,
      currency: "HUF",
      status: "partially_paid",
      lines: ["Tétel 1", "Tétel 2"],
      lineCount: 2,
    });
    expect(JSON.stringify(out.card)).not.toContain("belső megjegyzés");
  });

  it("a draft has no number; at most 5 line descriptions; no card when not found", async () => {
    mock_getInvoiceById.mockResolvedValue(
      invoice({ status: "draft", invoiceNumber: "  ", paidAmount: 0, lineItems: Array.from({ length: 7 }, (_, i) => line(i + 1)) }),
    );
    const draft = (await getTool("get_invoice")!.execute({ id: "i1" }, ctx)) as any;
    expect(draft.card.number).toBeNull();
    expect(draft.card.lines).toHaveLength(5);
    expect(draft.card.lineCount).toBe(7);
    mock_getInvoiceById.mockResolvedValue(null);
    const none = (await getTool("get_invoice")!.execute({ id: "x" }, ctx)) as any;
    expect(none).toEqual({ status: "not_found" });
  });

  it("an unpaid invoice past its due date shows as overdue; empty line descriptions are skipped", async () => {
    mock_getInvoiceById.mockResolvedValue(
      invoice({ status: "sent", dueDate: "2020-01-01", lineItems: [line(1), { ...line(2), description: "  " }, line(3)] }),
    );
    const out = (await getTool("get_invoice")!.execute({ id: "i1" }, ctx)) as any;
    expect(out.card.status).toBe("overdue");
    expect(out.invoice.status).toBe("sent");
    expect(out.card.lines).toEqual(["Tétel 1", "Tétel 3"]);
    expect(out.card.lineCount).toBe(3);
  });
});

describe("find_partner", () => {
  it("matches accent-insensitively among the account's own partners only", async () => {
    mock_listClients.mockResolvedValue([
      { id: "c1", name: "Kovács Étterem Kft.", taxNumber: "12345678-1-23", email: "a@b.hu" },
      { id: "c2", name: "Nagy Bt." },
    ]);
    const out = (await getTool("find_partner")!.execute({ query: "kovacs etterem" }, ctx)) as any;
    expect(mock_listClients).toHaveBeenCalledWith("acc-1");
    expect(out.partners.map((p: any) => p.id)).toEqual(["c1"]);
  });
});

describe("lookup_company", () => {
  it("delegates to the existing company search with the account's company", async () => {
    mock_getCompanyByUserId.mockResolvedValue({ id: "co" });
    mock_searchHungarianCompanies.mockResolvedValue({
      provider: "nav-only",
      results: [{ name: "X Kft.", taxNumber: "12345678-1-23", country: "HU", source: "nav" }],
    });
    const out = (await getTool("lookup_company")!.execute({ query: "12345678" }, ctx)) as any;
    expect(mock_searchHungarianCompanies).toHaveBeenCalledWith("12345678", { id: "co" });
    expect(out.results[0].name).toBe("X Kft.");
  });
});
