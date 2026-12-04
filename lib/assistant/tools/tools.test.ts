const mock_listInvoices = jest.fn();
const mock_listClients = jest.fn();
const mock_getDashboardSummaryFromDb = jest.fn();
const mock_getCompanyByUserId = jest.fn();
const mock_searchHungarianCompanies = jest.fn();

jest.mock("@/db", () => ({ db: {} }));
jest.mock("@/lib/invoices/service", () => ({ listInvoices: (...a: unknown[]) => mock_listInvoices(...a) }));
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
    expect(out).toEqual({ outstanding: 100, overdue: 40, overdueCount: 2, oldestOverdueDays: 9, currency: "HUF" });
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
