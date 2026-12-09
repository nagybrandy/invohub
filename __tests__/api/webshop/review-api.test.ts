// __tests__/api/webshop/review-api.test.ts
jest.mock("@/lib/api/session", () => ({
  requireSession: jest.fn(),
  sessionRole: (s: { scope?: { role?: string } } | null) => s?.scope?.role ?? "owner",
  unauthorizedResponse: () => Response.json({ error: "Unauthorized" }, { status: 401 }),
  jsonResponse: (data: unknown, status = 200) => Response.json(data, { status }),
}));

const mockList = jest.fn();
const mockIssue = jest.fn();
const mockDiscard = jest.fn();
jest.mock("@/lib/webshop/review", () => ({
  listReview: (...a: unknown[]) => mockList(...a),
  issueReviewItem: (...a: unknown[]) => mockIssue(...a),
  discardReviewItem: (...a: unknown[]) => mockDiscard(...a),
}));

import { requireSession } from "@/lib/api/session";
import { GET } from "@/app/api/webshop/review+api";
import { POST as ISSUE } from "@/app/api/webshop/review/[id]/issue+api";
import { POST as DISCARD } from "@/app/api/webshop/review/[id]/discard+api";

const mockSession = requireSession as jest.MockedFunction<typeof requireSession>;
const as = (role: string) => mockSession.mockResolvedValue({ user: { id: "u1" }, scope: { role } } as never);
const req = (method: string, url = "http://localhost/api/webshop/review") => new Request(url, { method });
const params = { params: Promise.resolve({ id: "l1" }) };

beforeEach(() => jest.clearAllMocks());

describe("GET /api/webshop/review", () => {
  it("401 without a session", async () => {
    mockSession.mockResolvedValue(null);
    expect((await GET(req("GET"))).status).toBe(401);
  });

  it("passes the reason filter and lets read-only roles list", async () => {
    as("viewer");
    mockList.mockResolvedValue({ items: [], counts: {}, total: 0 });
    const res = await GET(req("GET", "http://localhost/api/webshop/review?reason=thirdCountry"));
    expect(res.status).toBe(200);
    expect(mockList).toHaveBeenCalledWith("u1", { reason: "thirdCountry" });
    expect((await res.json()).canAct).toBe(false);
  });

  it("tells an accountant they can act", async () => {
    as("accountant");
    mockList.mockResolvedValue({ items: [], counts: {}, total: 0 });
    expect((await (await GET(req("GET"))).json()).canAct).toBe(true);
  });

  it("ignores an unknown reason filter", async () => {
    as("owner");
    mockList.mockResolvedValue({ items: [], counts: {}, total: 0 });
    await GET(req("GET", "http://localhost/api/webshop/review?reason=bogus"));
    expect(mockList).toHaveBeenCalledWith("u1", { reason: undefined });
  });
});

describe("POST /api/webshop/review/:id/issue", () => {
  it("viewer gets 403", async () => {
    as("viewer");
    expect((await ISSUE(req("POST"), params)).status).toBe(403);
    expect(mockIssue).not.toHaveBeenCalled();
  });

  it("accountant may issue", async () => {
    as("accountant");
    mockIssue.mockResolvedValue({ ok: true, invoiceId: "inv1" });
    const res = await ISSUE(req("POST"), params);
    expect(res.status).toBe(200);
    expect(mockIssue).toHaveBeenCalledWith("u1", "l1");
  });

  it("passes the paidMarkFailed flag through", async () => {
    as("owner");
    mockIssue.mockResolvedValue({ ok: true, invoiceId: "inv1", paidMarkFailed: true });
    expect(await (await ISSUE(req("POST"), params)).json()).toEqual({ invoiceId: "inv1", paidMarkFailed: true });
  });

  it.each([
    ["not_found", 404],
    ["blocking", 409],
    ["not_draft", 409],
    ["buyer_address_missing", 422],
    ["company_profile_incomplete", 422],
  ])("maps %s to %i", async (reason, status) => {
    as("owner");
    mockIssue.mockResolvedValue({ ok: false, reason });
    const res = await ISSUE(req("POST"), params);
    expect(res.status).toBe(status);
    expect((await res.json()).code).toBe(reason);
  });
});

describe("POST /api/webshop/review/:id/discard", () => {
  it("viewer gets 403", async () => {
    as("viewer");
    expect((await DISCARD(req("POST"), params)).status).toBe(403);
    expect(mockDiscard).not.toHaveBeenCalled();
  });

  it("discards, and maps failures", async () => {
    as("admin");
    mockDiscard.mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce({ ok: false, reason: "not_found" });
    expect((await DISCARD(req("POST"), params)).status).toBe(200);
    expect((await DISCARD(req("POST"), params)).status).toBe(404);
  });
});
