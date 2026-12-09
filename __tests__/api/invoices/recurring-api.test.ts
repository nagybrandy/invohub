jest.mock("@/lib/api/session", () => ({
  requireSession: jest.fn(),
  unauthorizedResponse: () => new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 }),
  jsonResponse: (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }),
}));
jest.mock("@/lib/recurring/service", () => ({
  listTemplates: jest.fn(),
  createTemplate: jest.fn(),
  getTemplate: jest.fn(),
  updateTemplate: jest.fn(),
  deleteTemplate: jest.fn(),
}));

import { GET as listGET, POST } from "@/app/api/invoices/recurring+api";
import { DELETE, GET, PATCH } from "@/app/api/invoices/recurring/[id]+api";
import { requireSession } from "@/lib/api/session";
import { createTemplate, deleteTemplate, getTemplate, listTemplates, updateTemplate } from "@/lib/recurring/service";

const mockSession = requireSession as jest.Mock;
const svc = { listTemplates, createTemplate, getTemplate, updateTemplate, deleteTemplate } as Record<string, jest.Mock>;

const URL_ = "https://app.test/api/invoices/recurring";
const json = (method: string, body: unknown, path = "") =>
  new Request(`${URL_}${path}`, { method, body: JSON.stringify(body), headers: { "content-type": "application/json" } });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

beforeEach(() => {
  jest.clearAllMocks();
  mockSession.mockResolvedValue({ user: { id: "acct-1" } });
});

describe("401 on every route without a session", () => {
  beforeEach(() => mockSession.mockResolvedValue(null));
  it.each([
    ["GET list", () => listGET(new Request(URL_))],
    ["POST", () => POST(json("POST", {}))],
    ["GET one", () => GET(new Request(`${URL_}/t1`), ctx("t1"))],
    ["PATCH", () => PATCH(json("PATCH", {}, "/t1"), ctx("t1"))],
    ["DELETE", () => DELETE(new Request(`${URL_}/t1`, { method: "DELETE" }), ctx("t1"))],
  ])("%s", async (_n, call) => {
    expect((await call()).status).toBe(401);
    for (const fn of Object.values(svc)) expect(fn).not.toHaveBeenCalled();
  });
});

describe("billing-account scoping (no IDOR)", () => {
  it("always passes session.user.id to the service", async () => {
    svc.listTemplates.mockResolvedValue([]);
    await listGET(new Request(URL_));
    expect(svc.listTemplates).toHaveBeenCalledWith("acct-1");

    svc.getTemplate.mockResolvedValue(null);
    await GET(new Request(`${URL_}/t1`), ctx("t1"));
    expect(svc.getTemplate).toHaveBeenCalledWith("acct-1", "t1");

    svc.updateTemplate.mockResolvedValue({ ok: true, value: {} });
    await PATCH(json("PATCH", { status: "paused" }, "/t1"), ctx("t1"));
    expect(svc.updateTemplate).toHaveBeenCalledWith("acct-1", "t1", { status: "paused" });

    svc.deleteTemplate.mockResolvedValue(true);
    await DELETE(new Request(`${URL_}/t1`, { method: "DELETE" }), ctx("t1"));
    expect(svc.deleteTemplate).toHaveBeenCalledWith("acct-1", "t1");
  });

  it("another account's template answers 404 on GET, PATCH and DELETE", async () => {
    svc.getTemplate.mockResolvedValue(null);
    svc.updateTemplate.mockResolvedValue({ ok: false, status: 404, code: "notFound" });
    svc.deleteTemplate.mockResolvedValue(false);
    expect((await GET(new Request(`${URL_}/other`), ctx("other"))).status).toBe(404);
    expect((await PATCH(json("PATCH", { status: "paused" }, "/other"), ctx("other"))).status).toBe(404);
    expect((await DELETE(new Request(`${URL_}/other`, { method: "DELETE" }), ctx("other"))).status).toBe(404);
  });

  it("creating from another account's invoice answers 404", async () => {
    svc.createTemplate.mockResolvedValue({ ok: false, status: 404, code: "notFound" });
    const res = await POST(json("POST", { sourceInvoiceId: "foreign", frequency: "monthly" }));
    expect(res.status).toBe(404);
    expect(svc.createTemplate).toHaveBeenCalledWith("acct-1", expect.objectContaining({ sourceInvoiceId: "foreign" }));
  });
});

describe("happy paths and validation", () => {
  it("POST creates (201)", async () => {
    svc.createTemplate.mockResolvedValue({ ok: true, value: { id: "t9" } });
    const res = await POST(json("POST", { sourceInvoiceId: "inv-1", frequency: "quarterly" }));
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ template: { id: "t9" } });
  });

  it("POST with an invalid body is 422 and never reaches the service", async () => {
    const res = await POST(json("POST", { sourceInvoiceId: "inv-1", frequency: "daily" }));
    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({ code: "invalidFrequency" });
    expect(svc.createTemplate).not.toHaveBeenCalled();
  });

  it("PATCH maps service 422s through", async () => {
    svc.updateTemplate.mockResolvedValue({ ok: false, status: 422, code: "startInPast" });
    const res = await PATCH(json("PATCH", { startDate: "2020-01-01" }, "/t1"), ctx("t1"));
    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({ code: "startInPast" });
  });

  it("pause / resume go through PATCH status; DELETE answers ok", async () => {
    svc.updateTemplate.mockResolvedValue({ ok: true, value: { id: "t1", status: "active" } });
    expect((await PATCH(json("PATCH", { status: "active" }, "/t1"), ctx("t1"))).status).toBe(200);
    svc.deleteTemplate.mockResolvedValue(true);
    const del = await DELETE(new Request(`${URL_}/t1`, { method: "DELETE" }), ctx("t1"));
    expect(await del.json()).toEqual({ ok: true });
  });
});
