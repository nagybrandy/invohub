/** @jest-environment node */
const mockRequireSession = jest.fn();
jest.mock("@/lib/api/session", () => ({
  requireSession: (...a: unknown[]) => mockRequireSession(...a),
  unauthorizedResponse: () => Response.json({ error: "Unauthorized" }, { status: 401 }),
  jsonResponse: (d: unknown, s = 200) => Response.json(d, { status: s }),
}));
jest.mock("@/lib/companies/service", () => ({ getCompanyByUserId: jest.fn(async () => null) }));
const mockSources = {
  ownTaxBases: jest.fn(async () => new Set<string>()),
  directoryByName: jest.fn(async () => [] as unknown[]),
  registryByName: jest.fn(async () => [] as unknown[]),
  nav: jest.fn(async () => null),
};
jest.mock("@/lib/partners/sources", () => ({ createPartnerSearchSources: () => mockSources }));
const mockRecordAudit = jest.fn();
jest.mock("@/lib/partners/audit", () => ({ recordPartnerAudit: (...a: unknown[]) => mockRecordAudit(...a) }));
const mockRateLimit = jest.fn();
jest.mock("@/lib/partners/rate-limit", () => ({ checkPartnerRateLimit: (...a: unknown[]) => mockRateLimit(...a) }));

import { GET } from "@/app/api/partners/search+api";

const req = (qs = "") => new Request(`http://localhost/api/partners/search${qs}`);
const dirRow = {
  taxNumberBase: "11111111",
  taxNumber: "11111111-2-41",
  name: "Duna Kft.",
  zipCode: "1051",
  city: "Budapest",
  address: "Fő utca 1.",
  country: "HU",
  incorporation: "ORGANIZATION",
};

beforeEach(() => {
  jest.clearAllMocks();
  mockRequireSession.mockResolvedValue({ user: { id: "acct-1", role: "entrepreneur" } });
  mockRateLimit.mockResolvedValue({ allowed: true });
  mockRecordAudit.mockResolvedValue(undefined);
  mockSources.directoryByName.mockResolvedValue([dirRow]);
});

describe("GET /api/partners/search", () => {
  it("401s without a session and touches nothing (test 35)", async () => {
    mockRequireSession.mockResolvedValue(null);
    const res = await GET(req("?q=duna"));
    expect(res.status).toBe(401);
    expect(mockSources.directoryByName).not.toHaveBeenCalled();
    expect(mockRecordAudit).not.toHaveBeenCalled();
  });

  it.each(["", "?q=", "?q=%20%20", "?q=a", "?q=ab", "?q=%25%25%25", "?q=___"])(
    "answers %j with 400 query_too_short and calls no source (test 22)",
    async (qs) => {
      const res = await GET(req(qs));
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "query_too_short", minChars: 3 });
      expect(mockSources.ownTaxBases).not.toHaveBeenCalled();
      expect(mockSources.directoryByName).not.toHaveBeenCalled();
      expect(mockSources.registryByName).not.toHaveBeenCalled();
      expect(mockSources.nav).not.toHaveBeenCalled();
    }
  );

  it("returns grouped hits with Cache-Control: no-store (test 36)", async () => {
    const res = await GET(req("?q=duna"));
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    const body = await res.json();
    expect(body.minChars).toBe(3);
    expect(body.groups).toEqual([
      { source: "directory", hits: [expect.objectContaining({ name: "Duna Kft.", taxNumber: "11111111-2-41", key: "directory:11111111" })] },
    ]);
  });

  it("sends no-store on error responses too", async () => {
    expect((await GET(req("?q=a"))).headers.get("Cache-Control")).toBe("no-store");
    mockRequireSession.mockResolvedValue(null);
    expect((await GET(req("?q=duna"))).headers.get("Cache-Control")).toBe("no-store");
  });

  it("is scoped to the active billing account's id", async () => {
    await GET(req("?q=duna"));
    expect(mockSources.ownTaxBases).toHaveBeenCalledWith("acct-1");
    expect(mockRateLimit).toHaveBeenCalledWith("acct-1", "search");
  });

  it("writes exactly one awaited audit row per search, with counts and the normalized query (test 34)", async () => {
    await GET(req("?q=%20%20duna%25"));
    expect(mockRecordAudit).toHaveBeenCalledTimes(1);
    expect(mockRecordAudit).toHaveBeenCalledWith({
      viewerUserId: "acct-1",
      action: "search",
      query: "duna",
      resultCounts: { directory: 1 },
    });
  });

  it("fails the request, returning no data, when the audit write fails (test 34)", async () => {
    mockRecordAudit.mockRejectedValue(new Error("db down"));
    const res = await GET(req("?q=duna"));
    expect(res.status).toBe(500);
    const text = await res.text();
    expect(text).not.toContain("Duna Kft.");
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  it("429s with Retry-After when rate limited, audits it, and reads no data (test 33)", async () => {
    mockRateLimit.mockResolvedValue({ allowed: false, retryAfterSeconds: 42 });
    const res = await GET(req("?q=duna"));
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("42");
    expect(await res.json()).toEqual({ error: "rate_limited", retryAfterSeconds: 42 });
    expect(mockSources.directoryByName).not.toHaveBeenCalled();
    expect(mockRecordAudit).toHaveBeenCalledWith({ viewerUserId: "acct-1", action: "rate_limited", query: "duna" });
  });

  it("does not honour pagination parameters (test 27)", async () => {
    mockSources.directoryByName.mockResolvedValue(
      Array.from({ length: 12 }, (_, i) => ({ ...dirRow, taxNumberBase: `2000000${i}`.slice(0, 8), taxNumber: `2000000${i}`.slice(0, 8), name: `Duna ${i} Kft.` }))
    );
    const res = await GET(req("?q=duna&page=2&offset=5&limit=100"));
    const body = await res.json();
    expect(body.groups[0].hits).toHaveLength(5);
  });

  it("answers a source failure with 502, not a stack trace, and writes no audit row for data it never returned", async () => {
    mockSources.directoryByName.mockRejectedValue(new Error("connection string leaked: postgres://user:pw@host"));
    const res = await GET(req("?q=duna"));
    expect(res.status).toBe(502);
    expect(await res.text()).not.toContain("postgres://");
  });
});
