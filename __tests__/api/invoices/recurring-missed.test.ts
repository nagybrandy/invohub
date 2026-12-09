jest.mock("@/lib/api/session", () => ({
  requireSession: jest.fn(),
  unauthorizedResponse: () => new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 }),
  jsonResponse: (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }),
}));
jest.mock("@/lib/recurring/missed", () => ({ resolveMissedPeriods: jest.fn() }));
jest.mock("@/lib/recurring/store", () => ({ recurringMissedStore: { transaction: jest.fn() } }));

import { POST } from "@/app/api/invoices/recurring/[id]/missed+api";
import { requireSession } from "@/lib/api/session";
import { resolveMissedPeriods } from "@/lib/recurring/missed";
import { canPerform } from "@/lib/workspaces/permissions";

const mockSession = requireSession as jest.Mock;
const mockResolve = resolveMissedPeriods as jest.Mock;

const URL_ = "https://app.test/api/invoices/recurring/t1/missed";
const post = (body: unknown) =>
  new Request(URL_, { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } });
const ctx = { params: Promise.resolve({ id: "t1" }) };
const good = { periodDates: ["2027-01-15"], action: "create" };

beforeEach(() => {
  jest.clearAllMocks();
  mockSession.mockResolvedValue({ user: { id: "acct-1" } });
});

describe("POST /api/invoices/recurring/[id]/missed", () => {
  it("401 without a session", async () => {
    mockSession.mockResolvedValue(null);
    expect((await POST(post(good), ctx)).status).toBe(401);
    expect(mockResolve).not.toHaveBeenCalled();
  });

  it("scopes by session.user.id; a template of another billing account answers 404", async () => {
    mockResolve.mockResolvedValue({ ok: false, status: 404, code: "notFound" });
    const res = await POST(post(good), ctx);
    expect(res.status).toBe(404);
    expect(mockResolve).toHaveBeenCalledWith("acct-1", "t1", good, expect.any(Date), expect.anything());
  });

  it("resolves the id from the URL when router params are missing", async () => {
    mockResolve.mockResolvedValue({ ok: false, status: 404, code: "notFound" });
    await POST(post(good), {});
    expect(mockResolve).toHaveBeenCalledWith("acct-1", "t1", good, expect.any(Date), expect.anything());
  });

  it.each([
    ["empty list", { ...good, periodDates: [] }],
    ["25 dates", { ...good, periodDates: Array.from({ length: 25 }, (_, i) => `2027-01-${String((i % 28) + 1).padStart(2, "0")}`) }],
    ["duplicate", { ...good, periodDates: ["2027-01-15", "2027-01-15"] }],
    ["bad date", { ...good, periodDates: ["15/01/2027"] }],
    ["bad action", { ...good, action: "nope" }],
  ])("422 invalid_input on %s, service not called", async (_n, body) => {
    const res = await POST(post(body), ctx);
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({ error: "invalid_input", code: "invalid_input" });
    expect(mockResolve).not.toHaveBeenCalled();
  });

  it("422 on a non-JSON body", async () => {
    const res = await POST(new Request(URL_, { method: "POST", body: "nope" }), ctx);
    expect(res.status).toBe(422);
  });

  it("200 with the create result shape", async () => {
    const value = {
      created: [{ periodDate: "2027-01-15", invoiceId: "inv1" }],
      dismissed: [],
      alreadyHandled: [],
      template: { id: "t1", missedPeriods: [] },
    };
    mockResolve.mockResolvedValue({ ok: true, value });
    const res = await POST(post(good), ctx);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(value);
  });

  it("200 with the dismiss result shape", async () => {
    const value = { created: [], dismissed: ["2027-01-15"], alreadyHandled: [], template: { id: "t1", missedPeriods: [] } };
    mockResolve.mockResolvedValue({ ok: true, value });
    const res = await POST(post({ ...good, action: "dismiss" }), ctx);
    expect(await res.json()).toEqual(value);
  });

  it("passes error codes through, with allowed for the count limit", async () => {
    mockResolve.mockResolvedValue({ ok: false, status: 422, code: "missed_exceeds_remaining", allowed: 2 });
    let res = await POST(post(good), ctx);
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({ error: "missed_exceeds_remaining", code: "missed_exceeds_remaining", allowed: 2 });
    for (const code of ["not_missed", "partner_missing"]) {
      mockResolve.mockResolvedValue({ ok: false, status: 422, code });
      res = await POST(post(good), ctx);
      expect(await res.json()).toEqual({ error: code, code });
    }
  });

  it("500 when the service throws", async () => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    mockResolve.mockRejectedValue(new Error("db"));
    expect((await POST(post(good), ctx)).status).toBe(500);
  });
});

describe("permissions", () => {
  it("an accountant may POST …/missed, a viewer may not", () => {
    expect(canPerform("accountant", "POST", "/api/invoices/recurring/t1/missed")).toBe(true);
    expect(canPerform("viewer", "POST", "/api/invoices/recurring/t1/missed")).toBe(false);
  });
});
