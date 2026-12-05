jest.mock("@/db", () => ({ db: {} }));
jest.mock("@/lib/api/api-key-auth", () => ({
  requireApiKeyForV1: jest.fn(),
  jsonApiResponse: (data: unknown, status = 200) => Response.json(data, { status }),
}));
jest.mock("@/lib/webshop/store", () => ({
  findConnectionByApiKeyId: jest.fn(),
  webshopStore: { list: jest.fn() },
}));
jest.mock("@/lib/webshop/default-deps", () => ({ defaultProcessDeps: () => ({ tag: "deps" }) }));
jest.mock("@/lib/webshop/process-order", () => ({ processWebshopOrder: jest.fn() }));

import { GET, POST } from "@/app/api/v1/webshop/orders+api";
import { requireApiKeyForV1 } from "@/lib/api/api-key-auth";
import { baseOrder } from "@/lib/webshop/fixtures";
import { processWebshopOrder } from "@/lib/webshop/process-order";
import { findConnectionByApiKeyId, webshopStore } from "@/lib/webshop/store";

const auth = requireApiKeyForV1 as jest.Mock;
const findConn = findConnectionByApiKeyId as jest.Mock;
const process_ = processWebshopOrder as jest.Mock;
const list = webshopStore.list as jest.Mock;

const post = (body: unknown, raw = false) =>
  POST(new Request("http://x/api/v1/webshop/orders", { method: "POST", body: raw ? (body as string) : JSON.stringify(body) }));

beforeEach(() => {
  jest.resetAllMocks();
  auth.mockResolvedValue({ ok: true, userId: "u1", apiKey: { id: "k1", userId: "u1", scopes: ["webshop:orders"] } });
  findConn.mockResolvedValue({ id: "c1", userId: "u1", status: "active", settings: {}, createdAt: "2026-01-01T00:00:00Z" });
});

describe("POST /api/v1/webshop/orders", () => {
  it("requires the webshop:orders scope", async () => {
    await post(baseOrder());
    expect(auth).toHaveBeenCalledWith(expect.any(Request), { scope: "webshop:orders" });
  });

  it("passes through an auth failure", async () => {
    auth.mockResolvedValue({ ok: false, response: Response.json({ code: "insufficientScope" }, { status: 403 }) });
    expect((await post(baseOrder())).status).toBe(403);
  });

  it("403 noWebshopConnection / connectionDisabled", async () => {
    findConn.mockResolvedValue(null);
    const a = await post(baseOrder());
    expect(a.status).toBe(403);
    expect((await a.json()).code).toBe("noWebshopConnection");
    findConn.mockResolvedValue({ id: "c1", userId: "u1", status: "disabled", settings: {}, createdAt: "" });
    const b = await post(baseOrder());
    expect((await b.json()).code).toBe("connectionDisabled");
  });

  it("rejects on Content-Length before reading the body", async () => {
    const req = new Request("http://x/api/v1/webshop/orders", {
      method: "POST",
      body: "{}",
      headers: { "content-length": String(300 * 1024) },
    });
    const textSpy = jest.spyOn(req, "text");
    const res = await POST(req);
    expect(res.status).toBe(413);
    expect(textSpy).not.toHaveBeenCalled();
  });

  it("ignores a legacy NULL-scope key even if a connection row points at it", async () => {
    auth.mockResolvedValue({ ok: true, userId: "u1", apiKey: { id: "k1", userId: "u1", scopes: null } });
    const res = await post(baseOrder());
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe("noWebshopConnection");
    expect(process_).not.toHaveBeenCalled();
  });

  it("400 invalidJson, validationFailed, unsupportedSchemaVersion; 413 payloadTooLarge", async () => {
    const a = await post("not json", true);
    expect([a.status, (await a.json()).code]).toEqual([400, "invalidJson"]);
    const b = await post({ ...baseOrder(), lines: [] });
    const bb = await b.json();
    expect([b.status, bb.code]).toEqual([400, "validationFailed"]);
    expect(bb.errors[0].path).toBe("lines");
    const c = await post({ ...baseOrder(), schemaVersion: 3 });
    expect([c.status, (await c.json()).code]).toEqual([400, "unsupportedSchemaVersion"]);
    const d = await post("x".repeat(300 * 1024), true);
    expect([d.status, (await d.json()).code]).toEqual([413, "payloadTooLarge"]);
    expect(process_).not.toHaveBeenCalled();
  });

  it("delegates a valid order and returns its status, body and headers", async () => {
    process_.mockResolvedValue({ status: 409, body: { code: "orderInProgress" }, headers: { "Retry-After": "5" } });
    const res = await post(baseOrder());
    expect(res.status).toBe(409);
    expect(res.headers.get("Retry-After")).toBe("5");
    expect(process_).toHaveBeenCalledWith(expect.objectContaining({ id: "c1" }), expect.objectContaining({ schemaVersion: 1 }), { tag: "deps" });
  });

  it("unexpected errors become a 500 without leaking details", async () => {
    process_.mockRejectedValue(new Error("secret db detail"));
    const res = await post(baseOrder());
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain("secret");
  });
});

describe("GET /api/v1/webshop/orders (draft listing)", () => {
  it("lists only the key's own connection, defaulting to drafts, with filters", async () => {
    list.mockResolvedValue({ items: [{ id: "l1" }], total: 1 });
    const res = await GET(new Request("http://x/api/v1/webshop/orders?reason=unknownVat&limit=5&offset=2"));
    expect(res.status).toBe(200);
    expect(list).toHaveBeenCalledWith("u1", { connectionId: "c1", state: "draft", reason: "unknownVat", limit: 5, offset: 2 });
    expect(await res.json()).toEqual({ items: [{ id: "l1" }], total: 1, limit: 5, offset: 2 });
  });

  it("rejects a disabled connection with 403 and never leaks userId", async () => {
    findConn.mockResolvedValue({ id: "c1", userId: "u1", status: "disabled", settings: {}, createdAt: "" });
    const res = await GET(new Request("http://x/api/v1/webshop/orders"));
    expect([res.status, (await res.json()).code]).toEqual([403, "connectionDisabled"]);

    findConn.mockResolvedValue({ id: "c1", userId: "u1", status: "active", settings: {}, createdAt: "" });
    list.mockResolvedValue({ items: [{ id: "l1", userId: "u1", state: "draft" }], total: 1 });
    const ok = await GET(new Request("http://x/api/v1/webshop/orders"));
    expect((await ok.json()).items).toEqual([{ id: "l1", state: "draft" }]);
  });

  it("rejects unknown states and unknown reason codes with 400", async () => {
    expect((await GET(new Request("http://x/api/v1/webshop/orders?state=bogus"))).status).toBe(400);
    expect((await GET(new Request("http://x/api/v1/webshop/orders?reason=bogus"))).status).toBe(400);
  });

  it("clamps limit", async () => {
    list.mockResolvedValue({ items: [], total: 0 });
    await GET(new Request("http://x/api/v1/webshop/orders?limit=9999"));
    expect(list.mock.calls[0][1].limit).toBe(100);
  });

  it("403 when the key has no connection", async () => {
    findConn.mockResolvedValue(null);
    expect((await GET(new Request("http://x/api/v1/webshop/orders"))).status).toBe(403);
  });
});
