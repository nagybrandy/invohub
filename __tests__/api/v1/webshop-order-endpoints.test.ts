jest.mock("@/lib/api/api-key-auth", () => ({
  requireApiKeyForV1: jest.fn(),
  jsonApiResponse: (data: unknown, status = 200) => Response.json(data, { status }),
}));
const mockFindConnection = jest.fn();
const mockFindLink = jest.fn();
const mockRecordRefund = jest.fn();
const mockSavePending = jest.fn();
const mockNotify = jest.fn();
jest.mock("@/lib/notifications/service", () => ({ createNotificationOnce: (...a: unknown[]) => mockNotify(...a) }));
jest.mock("@/lib/webshop/store", () => ({
  findConnectionByApiKeyId: (...a: unknown[]) => mockFindConnection(...a),
  recordRefund: (...a: unknown[]) => mockRecordRefund(...a),
  savePendingRefund: (...a: unknown[]) => mockSavePending(...a),
  webshopStore: { findLink: (...a: unknown[]) => mockFindLink(...a) },
}));
const mockGetInvoice = jest.fn();
jest.mock("@/lib/invoices/service", () => ({ getInvoiceById: (...a: unknown[]) => mockGetInvoice(...a) }));
jest.mock("@/lib/invoices/build-pdf-context", () => ({ buildInvoicePdfContext: jest.fn().mockResolvedValue({}) }));
jest.mock("@/lib/invoices/generate-pdf", () => ({
  generateInvoicePdf: jest.fn().mockResolvedValue(Buffer.from("%PDF-1.4 x")),
  invoicePdfFilename: (n: string) => `${n}.pdf`,
}));

import { GET as getOrder } from "@/app/api/v1/webshop/orders/[id]+api";
import { GET as getPdf } from "@/app/api/v1/webshop/orders/[id]/pdf+api";
import { POST as postRefund } from "@/app/api/v1/webshop/orders/[id]/refund+api";
import { requireApiKeyForV1 } from "@/lib/api/api-key-auth";

const mockAuth = requireApiKeyForV1 as jest.MockedFunction<typeof requireApiKeyForV1>;
const params = (id: string) => ({ params: Promise.resolve({ id }) });
const conn = { id: "c1", userId: "u1", status: "active", settings: {}, createdAt: "" };
const link = (over: Record<string, unknown> = {}) => ({
  id: "l1", connectionId: "c1", userId: "u1", externalOrderId: "1241", externalOrderNumber: "1241", invoiceId: "inv1",
  state: "finalized", reasons: [], claimedAt: "", orderTotal: "12700", currency: "HUF", ...over,
});
const refundBody = { schemaVersion: 1, mode: "live", type: "refund", refundId: "r_1", full: true, amount: 1, currency: "HUF", reason: "x", occurredAt: "2026-12-02T13:05:00Z" };
const post = (b: unknown) => new Request("http://x/api/v1/webshop/orders/1241/refund", { method: "POST", body: JSON.stringify(b) });
const get = (suffix = "") => new Request(`http://x/api/v1/webshop/orders/1241${suffix}`);

beforeEach(() => {
  jest.clearAllMocks();
  mockAuth.mockResolvedValue({ ok: true, userId: "u1", apiKey: { id: "k1", userId: "u1", scopes: ["webshop:orders", "webshop:taxpayer"] } } as never);
  mockFindConnection.mockResolvedValue(conn);
  mockFindLink.mockResolvedValue(link());
  mockGetInvoice.mockResolvedValue({ id: "inv1", invoiceNumber: "INV-1", status: "unpaid", currency: "HUF" });
});

describe("GET /orders/:id", () => {
  it("looks the order up in the key's own connection only", async () => {
    const res = await getOrder(get(), params("1241"));
    expect(mockFindLink).toHaveBeenCalledWith("c1", "1241");
    expect((await res.json()).outcome).toBe("finalized");
  });
  it("404 unknown order, 403 without connection", async () => {
    mockFindLink.mockResolvedValue(null);
    expect((await getOrder(get(), params("1241"))).status).toBe(404);
    mockFindConnection.mockResolvedValue(null);
    expect((await getOrder(get(), params("1241"))).status).toBe(403);
  });
});

describe("no-store", () => {
  it("order, pdf and refund responses are Cache-Control: no-store", async () => {
    expect((await getOrder(get(), params("1241"))).headers.get("Cache-Control")).toBe("no-store");
    expect((await postRefund(post(refundBody), params("1241"))).headers.get("Cache-Control")).toBe("no-store");
    mockFindLink.mockResolvedValue(link({ state: "draft" }));
    expect((await getPdf(get("/pdf"), params("1241"))).headers.get("Cache-Control")).toBe("no-store");
  });
});

describe("GET /orders/:id/pdf", () => {
  it("streams the PDF of an issued invoice", async () => {
    const res = await getPdf(get("/pdf"), params("1241"));
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("application/pdf");
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
  });
  it("409 invoiceNotIssued for a draft; 404 for another connection's order", async () => {
    mockFindLink.mockResolvedValue(link({ state: "draft" }));
    const res = await getPdf(get("/pdf"), params("1241"));
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe("invoiceNotIssued");
    mockFindLink.mockResolvedValue(null);
    expect((await getPdf(get("/pdf"), params("1241"))).status).toBe(404);
  });
});

describe("POST /orders/:id/refund", () => {
  it("flags a finalized invoice for manual storno without touching it", async () => {
    const res = await postRefund(post(refundBody), params("1241"));
    expect(res.status).toBe(202);
    expect((await res.json()).action).toBe("manualStornoRequired");
    expect(mockRecordRefund).toHaveBeenCalledWith("l1", expect.objectContaining({ refundState: "reported" }));
  });
  it("creates exactly one in-app notification linking to the invoice, with an i18n-keyed text", async () => {
    await postRefund(post(refundBody), params("1241"));
    expect(mockNotify).toHaveBeenCalledTimes(1);
    expect(mockNotify).toHaveBeenCalledWith(
      "u1",
      expect.objectContaining({
        href: "/invoices/inv1",
        referenceKey: "webshop-refund:l1:r_1",
        title: expect.stringContaining("notifications.content.webshopRefundTitle"),
      }),
    );
  });
  it("parks a refund for an order that has not arrived yet (no 404, no notification)", async () => {
    mockFindLink.mockResolvedValue(null);
    const res = await postRefund(post(refundBody), params("1241"));
    expect(res.status).toBe(202);
    expect(mockSavePending).toHaveBeenCalledWith("c1", "1241", expect.objectContaining({ refundId: "r_1" }));
    expect(mockNotify).not.toHaveBeenCalled();
  });
  it("400 on invalid body, 400 on invalid JSON", async () => {
    expect((await postRefund(post({ ...refundBody, type: "x" }), params("1241"))).status).toBe(400);
    expect((await postRefund(new Request("http://x/", { method: "POST", body: "{" }), params("1241"))).status).toBe(400);
  });
});
