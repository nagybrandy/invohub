// 402 planLimitReached on the remaining finalize-capable routes.
/** @jest-environment node */
const mockUpsert = jest.fn();
const mockPerformConvert = jest.fn();
const mockUpdateDraft = jest.fn();

jest.mock("@/lib/api/session", () => ({
  requireSession: jest.fn(async () => ({ user: { id: "u1" } })),
  unauthorizedResponse: jest.fn(() => new Response("{}", { status: 401 })),
  jsonResponse: (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }),
}));
jest.mock("@/lib/api/api-key-auth", () => ({
  requireApiKeyForV1: jest.fn(async () => ({ ok: true, userId: "u1" })),
  jsonApiResponse: (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }),
}));
jest.mock("@/lib/api/idempotency", () => ({
  withIdempotency: async (_r: Request, _u: string, _k: unknown, fn: () => Promise<{ status: number; body: unknown }>) => {
    const { status, body } = await fn();
    return new Response(JSON.stringify(body), { status });
  },
}));
jest.mock("@/lib/api/resolve-id-param", () => ({ resolveIdParam: jest.fn(async () => "inv-1") }));
jest.mock("@/lib/invoices/service", () => ({
  upsertInvoice: (...a: unknown[]) => mockUpsert(...a),
  getInvoiceById: jest.fn(async () => ({ id: "inv-1", lineItems: [] })),
  duplicateInvoice: (i: unknown) => i,
  deleteDraftInvoiceById: jest.fn(),
}));
jest.mock("@/lib/invoices/convert-handler", () => ({ performConvert: (...a: unknown[]) => mockPerformConvert(...a) }));
jest.mock("@/lib/invoices/create-from-payload", () => ({ updateDraftInvoiceFromPayload: (...a: unknown[]) => mockUpdateDraft(...a) }));
jest.mock("@/lib/import/import-flag", () => ({ isInvoiceImportEnabled: () => true }));
jest.mock("@/lib/import/parse-invoices", () => ({ parseInvoiceSpreadsheet: () => [{ id: "d1", lineItems: [] }] }));
jest.mock("@/lib/nav/auto-submit", () => ({ autoSubmitToNavOnFinalize: jest.fn(async () => null) }));

import { POST as duplicate } from "@/app/api/invoices/[id]/duplicate+api";
import { POST as convert } from "@/app/api/invoices/[id]/convert+api";
import { POST as v1Convert } from "@/app/api/v1/invoices/[id]/convert+api";
import { PATCH as v1Patch } from "@/app/api/v1/invoices/[id]+api";
import { POST as importInvoices } from "@/app/api/import/invoices+api";
import { PlanLimitReachedError } from "@/lib/billing/errors";

const params = { params: Promise.resolve({ id: "inv-1" }) };
const post = (path: string, body: unknown = {}) => new Request(`http://localhost${path}`, { method: "POST", body: JSON.stringify(body) });

describe("plan limit -> 402 on every finalize-capable route", () => {
  it("duplicate", async () => {
    mockUpsert.mockRejectedValueOnce(new PlanLimitReachedError(15));
    const res = await duplicate(post("/api/invoices/inv-1/duplicate"), params);
    expect(res.status).toBe(402);
    expect(await res.json()).toMatchObject({ code: "planLimitReached" });
  });

  it("import", async () => {
    mockUpsert.mockRejectedValueOnce(new PlanLimitReachedError(15));
    const res = await importInvoices(
      new Request("http://localhost/api/import/invoices", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ base64: "AAAA" }),
      })
    );
    expect(res.status).toBe(402);
    expect(await res.json()).toMatchObject({ code: "planLimitReached" });
  });

  it("proforma convert (internal)", async () => {
    mockPerformConvert.mockRejectedValueOnce(new PlanLimitReachedError(15));
    const res = await convert(post("/api/invoices/inv-1/convert"), params);
    expect(res.status).toBe(402);
  });

  it("proforma convert (v1)", async () => {
    mockPerformConvert.mockRejectedValueOnce(new PlanLimitReachedError(15));
    const res = await v1Convert(post("/api/v1/invoices/inv-1/convert"), params);
    expect(res.status).toBe(402);
  });

  it("v1 PATCH", async () => {
    mockUpdateDraft.mockResolvedValueOnce({ ok: false, reason: "plan_limit_reached", limit: 15 });
    const res = await v1Patch(new Request("http://localhost/api/v1/invoices/inv-1", { method: "PATCH", body: "{}" }), params);
    expect(res.status).toBe(402);
    expect(await res.json()).toMatchObject({ code: "planLimitReached", limit: 15 });
  });
});
