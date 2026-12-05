/** @jest-environment node */
const mockRequireSession = jest.fn();
jest.mock("@/lib/api/session", () => ({
  requireSession: (...a: unknown[]) => mockRequireSession(...a),
  unauthorizedResponse: () => Response.json({ error: "Unauthorized" }, { status: 401 }),
  jsonResponse: (d: unknown, s = 200) => Response.json(d, { status: s }),
}));
jest.mock("@/lib/companies/service", () => ({ getCompanyByUserId: jest.fn(async () => null) }));
const mockNav = jest.fn();
jest.mock("@/lib/partners/sources", () => ({ createPartnerSearchSources: () => ({ nav: (...a: unknown[]) => mockNav(...a) }) }));
const mockRecordAudit = jest.fn();
jest.mock("@/lib/partners/audit", () => ({ recordPartnerAudit: (...a: unknown[]) => mockRecordAudit(...a) }));
const mockRateLimit = jest.fn();
jest.mock("@/lib/partners/rate-limit", () => ({ checkPartnerRateLimit: (...a: unknown[]) => mockRateLimit(...a) }));

import { POST } from "@/app/api/partners/resolve+api";
import { signPickToken, PICK_TOKEN_TTL_MS } from "@/lib/partners/pick-token";

// Test-only value; production reads PARTNER_PICK_TOKEN_SECRET.
const SECRET = "test-secret-not-a-real-one-0123456789";
const saved = process.env.PARTNER_PICK_TOKEN_SECRET;

const post = (body: unknown) =>
  new Request("http://localhost/api/partners/resolve", { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) });
const token = (over: Partial<{ source: "nav" | "directory" | "network"; taxNumberBase: string; viewerUserId: string }> = {}, at = new Date()) =>
  signPickToken({ source: "nav", taxNumberBase: "12345678", viewerUserId: "acct-1", ...over }, SECRET, at);

beforeEach(() => {
  jest.clearAllMocks();
  process.env.PARTNER_PICK_TOKEN_SECRET = SECRET;
  mockRequireSession.mockResolvedValue({ user: { id: "acct-1" } });
  mockRateLimit.mockResolvedValue({ allowed: true });
  mockRecordAudit.mockResolvedValue(undefined);
  mockNav.mockResolvedValue({ name: "Kiss Ede e.v.", taxNumber: "12345678-1-41", zipCode: "9021", city: "Győr", address: "Magán utca 5.", country: "HU", incorporation: "SELF_EMPLOYED" });
});
afterAll(() => {
  if (saved === undefined) delete process.env.PARTNER_PICK_TOKEN_SECRET;
  else process.env.PARTNER_PICK_TOKEN_SECRET = saved;
});

describe("POST /api/partners/resolve", () => {
  it("401s without a session (test 35)", async () => {
    mockRequireSession.mockResolvedValue(null);
    const res = await POST(post({ pickToken: token() }));
    expect(res.status).toBe(401);
    expect(mockNav).not.toHaveBeenCalled();
  });

  it("returns the full address for a valid token, no-store, and audits the resolve (tests 34, 36)", async () => {
    const res = await POST(post({ pickToken: token() }));
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(await res.json()).toEqual({
      name: "Kiss Ede e.v.",
      taxNumber: "12345678-1-41",
      zipCode: "9021",
      city: "Győr",
      address: "Magán utca 5.",
      country: "HU",
    });
    expect(mockNav).toHaveBeenCalledWith("12345678");
    expect(mockRecordAudit).toHaveBeenCalledWith({
      viewerUserId: "acct-1",
      action: "resolve",
      source: "nav",
      targetTaxBase: "12345678",
    });
  });

  it("fails closed with 503 when the signing secret is not configured", async () => {
    const t = token();
    delete process.env.PARTNER_PICK_TOKEN_SECRET;
    const res = await POST(post({ pickToken: t }));
    expect(res.status).toBe(503);
    expect(mockNav).not.toHaveBeenCalled();
  });

  it("403s a tampered token (test 30)", async () => {
    const [body, sig] = token().split(".");
    const res = await POST(post({ pickToken: `${body}.${sig.slice(0, -3)}abc` }));
    expect(res.status).toBe(403);
    expect(mockNav).not.toHaveBeenCalled();
  });

  it("403s an expired token (test 30)", async () => {
    const old = token({}, new Date(Date.now() - PICK_TOKEN_TTL_MS - 5000));
    expect((await POST(post({ pickToken: old }))).status).toBe(403);
  });

  it("403s a token issued to another viewer (test 30)", async () => {
    expect((await POST(post({ pickToken: token({ viewerUserId: "someone-else" }) }))).status).toBe(403);
    expect(mockNav).not.toHaveBeenCalled();
  });

  it("403s a missing or non-string token and a malformed body", async () => {
    expect((await POST(post({}))).status).toBe(403);
    expect((await POST(post({ pickToken: 5 }))).status).toBe(403);
    expect((await POST(post("not json"))).status).toBe(403);
  });

  it("404s when the taxpayer can no longer be resolved", async () => {
    mockNav.mockResolvedValue(null);
    expect((await POST(post({ pickToken: token() }))).status).toBe(404);
    mockNav.mockResolvedValue({ name: "", taxNumber: "12345678", country: "HU" });
    expect((await POST(post({ pickToken: token() }))).status).toBe(404);
  });

  it("404s a network-source token (the network source ships later)", async () => {
    expect((await POST(post({ pickToken: token({ source: "network" }) }))).status).toBe(404);
    expect(mockNav).not.toHaveBeenCalled();
  });

  it("429s with Retry-After and audits it when over the resolve limit (test 33)", async () => {
    mockRateLimit.mockResolvedValue({ allowed: false, retryAfterSeconds: 300 });
    const res = await POST(post({ pickToken: token() }));
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("300");
    expect(mockRateLimit).toHaveBeenCalledWith("acct-1", "resolve");
    expect(mockNav).not.toHaveBeenCalled();
  });

  it("fails the request, returning no address, when the audit write fails (test 34)", async () => {
    mockRecordAudit.mockRejectedValue(new Error("db down"));
    const res = await POST(post({ pickToken: token() }));
    expect(res.status).toBe(500);
    expect(await res.text()).not.toContain("Magán utca");
  });
});
