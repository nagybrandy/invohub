jest.mock("@/lib/api/api-key-auth", () => ({
  requireApiKeyForV1: jest.fn(),
  jsonApiResponse: (data: unknown, status = 200) => Response.json(data, { status }),
}));
const mockFindConnection = jest.fn();
jest.mock("@/lib/webshop/store", () => ({ findConnectionByApiKeyId: (...a: unknown[]) => mockFindConnection(...a) }));
jest.mock("@/lib/companies/service", () => ({ getCompanyByUserId: jest.fn().mockResolvedValue(null) }));
const mockLookup = jest.fn();
jest.mock("@/lib/company/lookup", () => ({ lookupCompanyByTaxNumber: (...a: unknown[]) => mockLookup(...a) }));
jest.mock("@/lib/company/directory", () => ({ companyDirectory: {} }));
jest.mock("@/lib/nav/environment", () => ({ isNavProductionEnabled: () => false }));

import { POST } from "@/app/api/v1/webshop/taxpayer-lookup+api";
import { requireApiKeyForV1 } from "@/lib/api/api-key-auth";
import { resetRateLimitsForTests } from "@/lib/api/rate-limit";

const mockAuth = requireApiKeyForV1 as jest.MockedFunction<typeof requireApiKeyForV1>;
const req = (body: unknown) => new Request("http://localhost/api/v1/webshop/taxpayer-lookup", { method: "POST", body: JSON.stringify(body) });
const org = { name: "Minta Kft.", taxNumber: "12345676-2-41", zipCode: "1117", city: "Budapest", address: "Fő u. 1.", country: "HU", incorporation: "ORGANIZATION" };

beforeEach(() => {
  jest.clearAllMocks();
  resetRateLimitsForTests();
  mockAuth.mockResolvedValue({ ok: true, userId: "u1", apiKey: { id: "k1", userId: "u1", scopes: ["webshop:orders", "webshop:taxpayer"] } } as never);
  mockFindConnection.mockResolvedValue({ id: "c1", userId: "u1", status: "active", settings: {}, createdAt: "" });
  mockLookup.mockResolvedValue(org);
});

describe("POST /api/v1/webshop/taxpayer-lookup", () => {
  it("requires the webshop:taxpayer scope", async () => {
    await POST(req({ taxNumber: "12345676-2-41" }));
    expect(mockAuth).toHaveBeenCalledWith(expect.anything(), { scope: "webshop:taxpayer" });
  });

  it("returns the company details for an organization", async () => {
    const res = await POST(req({ taxNumber: "12345676241" }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "valid", name: "Minta Kft.", zip: "1117", city: "Budapest", address: "Fő u. 1." });
  });

  it("returns no name or address for an egyéni vállalkozó", async () => {
    mockLookup.mockResolvedValue({ ...org, incorporation: "SELF_EMPLOYED" });
    expect(await (await POST(req({ taxNumber: "12345676-2-41" }))).json()).toEqual({ status: "valid" });
  });

  it("invalid format never reaches NAV; missing body field is a 400", async () => {
    expect(await (await POST(req({ taxNumber: "12345678-2-41" }))).json()).toEqual({ status: "invalid" });
    expect(mockLookup).not.toHaveBeenCalled();
    expect((await POST(req({}))).status).toBe(400);
  });

  it("403 without a webshop connection or when disabled", async () => {
    mockFindConnection.mockResolvedValue(null);
    expect((await POST(req({ taxNumber: "12345676-2-41" }))).status).toBe(403);
    mockFindConnection.mockResolvedValue({ id: "c1", userId: "u1", status: "disabled", settings: {}, createdAt: "" });
    expect((await POST(req({ taxNumber: "12345676-2-41" }))).status).toBe(403);
  });

  it("is never cached", async () => {
    expect((await POST(req({ taxNumber: "12345676-2-41" }))).headers.get("Cache-Control")).toBe("no-store");
  });

  it("has its own 30/min limit per key", async () => {
    for (let i = 0; i < 30; i++) expect((await POST(req({ taxNumber: "12345676-2-41" }))).status).toBe(200);
    const res = await POST(req({ taxNumber: "12345676-2-41" }));
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBeTruthy();
  });
});
