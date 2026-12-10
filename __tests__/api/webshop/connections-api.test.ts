// __tests__/api/webshop/connections-api.test.ts
jest.mock("@/db", () => ({ db: {} }));
jest.mock("@/lib/api/session", () => ({
  requireSession: jest.fn(),
  sessionRole: (s: { scope?: { role?: string } } | null) => s?.scope?.role ?? "owner",
  unauthorizedResponse: () => Response.json({ error: "Unauthorized" }, { status: 401 }),
  jsonResponse: (data: unknown, status = 200) => Response.json(data, { status }),
}));

const mockList = jest.fn();
const mockCreate = jest.fn();
const mockRotate = jest.fn();
const mockDisable = jest.fn();
jest.mock("@/lib/webshop/connections", () => {
  class WebshopValidationError extends Error {
    code: string;
    constructor(code: string) {
      super(code);
      this.code = code;
    }
  }
  class WebshopConflictError extends Error {}
  return {
    WebshopValidationError,
    WebshopConflictError,
    listConnections: (...a: unknown[]) => mockList(...a),
    createConnection: (...a: unknown[]) => mockCreate(...a),
    rotateConnectionKey: (...a: unknown[]) => mockRotate(...a),
    disableConnection: (...a: unknown[]) => mockDisable(...a),
  };
});

import { requireSession } from "@/lib/api/session";
import { GET, POST } from "@/app/api/webshop/connections+api";
import { DELETE } from "@/app/api/webshop/connections/[id]+api";
import { POST as ROTATE } from "@/app/api/webshop/connections/[id]/rotate-key+api";
import { WebshopConflictError, WebshopValidationError } from "@/lib/webshop/connections";

const mockSession = requireSession as jest.MockedFunction<typeof requireSession>;
const as = (role: string) => mockSession.mockResolvedValue({ user: { id: "u1" }, scope: { role } } as never);
const req = (method: string, body?: unknown) =>
  new Request("http://localhost/api/webshop/connections", { method, body: body ? JSON.stringify(body) : undefined });
const params = { params: Promise.resolve({ id: "c1" }) };

beforeEach(() => jest.clearAllMocks());

describe("GET /api/webshop/connections", () => {
  it("401 without a session", async () => {
    mockSession.mockResolvedValue(null);
    expect((await GET(req("GET"))).status).toBe(401);
  });

  it.each(["owner", "admin", "accountant", "viewer"])("%s may read the list, with the manage flag", async (role) => {
    as(role);
    mockList.mockResolvedValue([{ id: "c1" }]);
    const res = await GET(req("GET"));
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.connections).toEqual([{ id: "c1" }]);
    expect(body.canManage).toBe(role === "owner" || role === "admin");
  });

  it("offers Shopify only when the switch and both credentials are set", async () => {
    as("owner");
    mockList.mockResolvedValue([]);
    const saved = { ...process.env };
    try {
      delete process.env.SHOPIFY_CONNECT_ENABLED;
      expect((await (await GET(req("GET"))).json()).shopifyConnect).toBe(false);
      Object.assign(process.env, { SHOPIFY_CONNECT_ENABLED: "1", SHOPIFY_CLIENT_ID: "id", SHOPIFY_CLIENT_SECRET: "secret" });
      expect((await (await GET(req("GET"))).json()).shopifyConnect).toBe(true);
    } finally {
      process.env = saved;
    }
  });
});

describe("POST /api/webshop/connections", () => {
  it.each(["accountant", "viewer"])("%s gets 403 and nothing is created", async (role) => {
    as(role);
    const res = await POST(req("POST", { platform: "woocommerce", name: "X", shopUrl: "https://x.hu" }));
    expect(res.status).toBe(403);
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it("owner creates a connection and receives the secret in the response only", async () => {
    as("owner");
    mockCreate.mockResolvedValue({ connectionId: "c1", publicKey: "ih_pk_a", secretKey: "ih_sk_b" });
    const res = await POST(req("POST", { platform: "woocommerce", name: "X", shopUrl: "https://x.hu" }));
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ connectionId: "c1", publicKey: "ih_pk_a", secretKey: "ih_sk_b" });
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("maps validation errors to 400 with a code", async () => {
    as("admin");
    mockCreate.mockRejectedValue(new WebshopValidationError("invalidUrl"));
    const res = await POST(req("POST", { platform: "woocommerce", name: "X", shopUrl: "http://x.hu" }));
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe("invalidUrl");
  });

  it("does not echo the secret into logs on failure", async () => {
    as("owner");
    const spy = jest.spyOn(console, "error").mockImplementation(() => undefined);
    mockCreate.mockRejectedValue(new Error("boom"));
    const res = await POST(req("POST", { platform: "woocommerce", name: "X", shopUrl: "https://x.hu" }));
    expect(res.status).toBe(500);
    expect(JSON.stringify(spy.mock.calls)).not.toMatch(/ih_sk_/);
    spy.mockRestore();
  });
});

describe("DELETE /api/webshop/connections/:id", () => {
  it("is closed to accountant and viewer", async () => {
    for (const role of ["accountant", "viewer"]) {
      as(role);
      expect((await DELETE(req("DELETE"), params)).status).toBe(403);
    }
    expect(mockDisable).not.toHaveBeenCalled();
  });

  it("admin disconnects; unknown id is 404", async () => {
    as("admin");
    mockDisable.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    expect((await DELETE(req("DELETE"), params)).status).toBe(204);
    expect((await DELETE(req("DELETE"), params)).status).toBe(404);
    expect(mockDisable).toHaveBeenCalledWith("u1", "c1");
  });
});

describe("POST /api/webshop/connections/:id/rotate-key", () => {
  it("is closed to accountant and viewer", async () => {
    as("accountant");
    expect((await ROTATE(req("POST"), params)).status).toBe(403);
    as("viewer");
    expect((await ROTATE(req("POST"), params)).status).toBe(403);
    expect(mockRotate).not.toHaveBeenCalled();
  });

  it("returns the new key once, no-store; 404 when unknown", async () => {
    as("owner");
    mockRotate.mockResolvedValueOnce({ publicKey: "ih_pk_n", secretKey: "ih_sk_n" }).mockResolvedValueOnce(null);
    const ok = await ROTATE(req("POST"), params);
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ publicKey: "ih_pk_n", secretKey: "ih_sk_n" });
    expect(ok.headers.get("cache-control")).toBe("no-store");
    expect((await ROTATE(req("POST"), params)).status).toBe(404);
  });

  it("maps a rotate conflict to 409", async () => {
    as("owner");
    mockRotate.mockRejectedValue(new WebshopConflictError());
    expect((await ROTATE(req("POST"), params)).status).toBe(409);
  });
});
