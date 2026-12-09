// Routes translate PlanLimitReachedError into a 402 { code: "planLimitReached" }.
/** @jest-environment node */
jest.mock("@/db", () => ({ db: {} }));
jest.mock("@/lib/billing/store", () => ({ getBillingAccount: jest.fn() }));

const mockUpsert = jest.fn();
const mockCreateReceipt = jest.fn();

jest.mock("@/lib/api/session", () => ({
  requireSession: jest.fn(async () => ({ user: { id: "u1" } })),
  unauthorizedResponse: jest.fn(() => new Response("{}", { status: 401 })),
  jsonResponse: (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }),
}));
jest.mock("@/lib/invoices/service", () => ({
  CompanyProfileIncompleteError: class extends Error {},
  findLiveConversionsForProformas: jest.fn(),
  getInvoiceById: jest.fn(async () => null),
  getInvoiceStats: jest.fn(),
  listInvoices: jest.fn(),
  upsertInvoice: (...args: unknown[]) => mockUpsert(...args),
}));
jest.mock("@/lib/invoices/exchange-rate-autofill", () => ({
  autofillMissingExchangeRate: jest.fn(async ({ exchangeRate }: { exchangeRate?: number }) => exchangeRate),
}));
jest.mock("@/lib/nav/auto-submit", () => ({ autoSubmitToNavOnFinalize: jest.fn(async () => null) }));
jest.mock("@/lib/receipts/service", () => ({
  ...jest.requireActual("@/lib/receipts/service"),
  createReceipt: (...args: unknown[]) => mockCreateReceipt(...args),
}));

import { POST as postInvoice } from "@/app/api/invoices+api";
import { POST as postReceipt } from "@/app/api/receipts+api";
import { PlanLimitReachedError } from "@/lib/billing/errors";

describe("plan limit -> HTTP 402", () => {
  it("POST /api/invoices", async () => {
    mockUpsert.mockRejectedValueOnce(new PlanLimitReachedError(15));
    const res = await postInvoice(
      new Request("http://localhost/api/invoices", {
        method: "POST",
        body: JSON.stringify({ status: "unpaid", clientName: "X", clientZipCode: "1011", clientCity: "Budapest", clientAddress: "Fő utca 1.", currency: "HUF", lineItems: [] }),
      })
    );
    expect(res.status).toBe(402);
    expect(await res.json()).toMatchObject({ code: "planLimitReached", limit: 15 });
  });

  it("POST /api/receipts", async () => {
    mockCreateReceipt.mockRejectedValueOnce(new PlanLimitReachedError(15));
    const res = await postReceipt(
      new Request("http://localhost/api/receipts", { method: "POST", body: JSON.stringify({ totalAmount: 5000 }) })
    );
    expect(res.status).toBe(402);
    expect(await res.json()).toMatchObject({ code: "planLimitReached" });
  });
});
