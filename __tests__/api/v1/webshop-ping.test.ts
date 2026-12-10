// __tests__/api/v1/webshop-ping.test.ts
jest.mock("@/lib/api/api-key-auth", () => ({
  requireApiKeyForV1: jest.fn(),
  jsonApiResponse: (data: unknown, status = 200) => Response.json(data, { status }),
}));

const mockFindConnection = jest.fn();
const mockTouch = jest.fn();
jest.mock("@/lib/webshop/store", () => ({
  findConnectionByApiKeyId: (...a: unknown[]) => mockFindConnection(...a),
  webshopStore: { touchConnection: (...a: unknown[]) => mockTouch(...a) },
}));

import { POST } from "@/app/api/v1/webshop/ping+api";
import { requireApiKeyForV1 } from "@/lib/api/api-key-auth";

const mockAuth = requireApiKeyForV1 as jest.MockedFunction<typeof requireApiKeyForV1>;
const scopes = ["webshop:orders", "webshop:taxpayer"];
const authOk = (s: string[] | null = scopes) =>
  mockAuth.mockResolvedValue({ ok: true, userId: "u1", apiKey: { id: "k1", userId: "u1", scopes: s } } as never);
const req = (body?: unknown) =>
  new Request("http://localhost/api/v1/webshop/ping", { method: "POST", body: body ? JSON.stringify(body) : undefined });

beforeEach(() => {
  jest.clearAllMocks();
  authOk();
  mockFindConnection.mockResolvedValue({ id: "c1", userId: "u1", name: "Minta Bolt", status: "pending", settings: {}, createdAt: "" });
});

describe("POST /api/v1/webshop/ping", () => {
  it("requires the webshop:orders scope", async () => {
    await POST(req());
    expect(mockAuth).toHaveBeenCalledWith(expect.anything(), { scope: "webshop:orders" });
  });

  it("passes through the auth failure", async () => {
    mockAuth.mockResolvedValue({ ok: false, response: Response.json({}, { status: 401 }) } as never);
    expect((await POST(req())).status).toBe(401);
    expect(mockTouch).not.toHaveBeenCalled();
  });

  it("stamps lastSeen (which flips pending to active) and answers with the connection", async () => {
    const res = await POST(req({ mode: "test", pluginVersion: "0.1.0" }));
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(mockTouch).toHaveBeenCalledWith("c1", expect.objectContaining({ mode: "test", pluginVersion: "0.1.0" }));
    expect(body).toMatchObject({ ok: true, connection: { name: "Minta Bolt" }, mode: "test" });
    expect(typeof body.serverTime).toBe("string");
  });

  it("defaults to live mode with no body", async () => {
    await POST(req());
    expect(mockTouch).toHaveBeenCalledWith("c1", expect.objectContaining({ mode: "live" }));
  });

  it("403 when the key has no connection, and for legacy full-access keys", async () => {
    mockFindConnection.mockResolvedValue(null);
    const res = await POST(req());
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe("noWebshopConnection");
    authOk(null);
    expect((await POST(req())).status).toBe(403);
  });

  it("403 for a disabled connection and never touches it", async () => {
    mockFindConnection.mockResolvedValue({ id: "c1", userId: "u1", name: "X", status: "disabled", settings: {}, createdAt: "" });
    const res = await POST(req());
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe("connectionDisabled");
    expect(mockTouch).not.toHaveBeenCalled();
  });
});
