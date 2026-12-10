/** @jest-environment node */
// Real incoming-invoice sync: NAV queryInvoiceDigest (INBOUND) -> incoming_invoice.
// The NAV client, company lookup and database are mocked; nothing leaves the process.
jest.mock("@/db", () => ({ db: { select: jest.fn(), insert: jest.fn() } }));
jest.mock("@/lib/companies/service", () => ({ getCompanyByUserId: jest.fn() }));
jest.mock("@/lib/nav/client", () => ({ getNavClient: jest.fn(), fetchIncomingInvoices: jest.fn() }));
jest.mock("@/lib/nav/resolve-credentials", () => ({
  ...jest.requireActual("@/lib/nav/resolve-credentials"),
  resolveNavCredentials: jest.fn(() => ({ login: "l", taxNumber: "11111111", environment: "test", source: "own" })),
}));

import { getCompanyByUserId } from "@/lib/companies/service";
import { getNavClient } from "@/lib/nav/client";
import { IncomingSyncError, syncIncomingFromNav } from "@/lib/nav/incoming-sync";
import { resolveNavCredentials } from "@/lib/nav/resolve-credentials";

const { db } = jest.requireMock("@/db");
const company = getCompanyByUserId as jest.Mock;
const clientFactory = getNavClient as jest.Mock;
const queryInvoiceDigest = jest.fn();
const values = jest.fn().mockResolvedValue(undefined);

const OWN = { navEnvironment: "test", navTechnicalUser: "tech", navTechnicalPassword: "pw", navXmlSignKey: "sk", navXmlChangeKey: "ck", taxNumber: "11111111-1-42" };
const digest = (invoiceNumber: string, supplierTaxNumber = "22222222") => ({
  invoiceNumber,
  invoiceOperation: "CREATE",
  invoiceIssueDate: "2026-12-01",
  supplierTaxNumber,
  supplierName: "Szállító Kft.",
  paymentDate: "2026-12-15",
  currency: "HUF",
  invoiceNetAmount: 1000,
  invoiceVatAmount: 270,
});

function selectReturns(rows: unknown[]) {
  db.select.mockReturnValue({ from: () => ({ where: () => Promise.resolve(rows) }) });
}

beforeEach(() => {
  jest.clearAllMocks();
  company.mockResolvedValue(OWN);
  clientFactory.mockReturnValue({ queryInvoiceDigest });
  db.insert.mockReturnValue({ values });
  selectReturns([]);
});

const NOW = new Date("2026-12-10T10:00:00Z");

describe("syncIncomingFromNav", () => {
  it("queries the company's NAV test environment INBOUND, page by page, and inserts new invoices", async () => {
    queryInvoiceDigest
      .mockResolvedValueOnce({ currentPage: 1, availablePage: 2, digests: [digest("A-1"), digest("A-2")] })
      .mockResolvedValueOnce({ currentPage: 2, availablePage: 2, digests: [digest("A-3")] });
    const result = await syncIncomingFromNav("u1", { now: NOW, days: 30 });
    expect(clientFactory).toHaveBeenCalledWith("test");
    expect(queryInvoiceDigest).toHaveBeenCalledTimes(2);
    expect(queryInvoiceDigest.mock.calls[0][1]).toEqual({ page: 1, dateFrom: "2026-11-11", dateTo: "2026-12-10" });
    expect(queryInvoiceDigest.mock.calls[1][1]).toMatchObject({ page: 2 });
    expect(result).toEqual({ synced: 3, scanned: 3 });
    expect(values.mock.calls[0][0]).toMatchObject({
      userId: "u1",
      navInvoiceId: "22222222/A-1",
      invoiceNumber: "A-1",
      totalAmount: "1270.00",
      status: "received",
    });
    expect(JSON.parse(values.mock.calls[0][0].rawPayload)).toMatchObject({ source: "nav", invoiceOperation: "CREATE" });
  });

  it("skips invoices already stored for this account", async () => {
    selectReturns([{ navInvoiceId: "22222222/A-1" }]);
    queryInvoiceDigest.mockResolvedValueOnce({ currentPage: 1, availablePage: 1, digests: [digest("A-1"), digest("A-2")] });
    expect(await syncIncomingFromNav("u1", { now: NOW, days: 10 })).toEqual({ synced: 1, scanned: 2 });
    expect(values).toHaveBeenCalledTimes(1);
  });

  it("splits a long range into 35-day windows", async () => {
    queryInvoiceDigest.mockResolvedValue({ currentPage: 1, availablePage: 0, digests: [] });
    await syncIncomingFromNav("u1", { now: NOW, days: 90 });
    expect(queryInvoiceDigest).toHaveBeenCalledTimes(3);
  });

  it("refuses demo mode: demo never shows supplier invoices", async () => {
    company.mockResolvedValue({ ...OWN, navEnvironment: "demo" });
    await expect(syncIncomingFromNav("u1", { now: NOW })).rejects.toMatchObject({ code: "navDemoMode" });
    expect(queryInvoiceDigest).not.toHaveBeenCalled();
  });

  it("needs the company's OWN technical user (the shared InvoHub test account belongs to another taxpayer)", async () => {
    company.mockResolvedValue({ ...OWN, navTechnicalUser: null });
    const err = await syncIncomingFromNav("u1", { now: NOW }).catch((e) => e);
    expect(err).toBeInstanceOf(IncomingSyncError);
    expect(err.code).toBe("navOwnCredentialsRequired");
    expect(resolveNavCredentials).not.toHaveBeenCalled();
  });

  it("turns missing/disabled credentials into navCredentials", async () => {
    const { NavCredentialsMissingError } = jest.requireActual("@/lib/nav/resolve-credentials");
    (resolveNavCredentials as jest.Mock).mockImplementationOnce(() => {
      throw new NavCredentialsMissingError("The NAV production environment is not enabled on this server.");
    });
    company.mockResolvedValue({ ...OWN, navEnvironment: "production" });
    await expect(syncIncomingFromNav("u1", { now: NOW })).rejects.toMatchObject({ code: "navCredentials" });
  });
});
