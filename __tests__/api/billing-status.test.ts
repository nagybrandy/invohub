/** @jest-environment node */
jest.mock("@/db", () => ({ db: {} }));

const mockRequireSession = jest.fn();
jest.mock("@/lib/api/session", () => ({
  requireSession: (...a: unknown[]) => mockRequireSession(...a),
  sessionRole: (s: { scope?: { role?: string } } | null) => s?.scope?.role ?? "owner",
  unauthorizedResponse: () => new Response("{}", { status: 401 }),
  jsonResponse: (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }),
}));

const mockGetBillingAccount = jest.fn();
const mockGetSubscriptionByUser = jest.fn();
jest.mock("@/lib/billing/store", () => ({
  getBillingAccount: (...a: unknown[]) => mockGetBillingAccount(...a),
  getSubscriptionByUser: (...a: unknown[]) => mockGetSubscriptionByUser(...a),
}));

import { GET } from "@/app/api/billing/status+api";

const ORIGINAL = { ...process.env };
const session = (role?: string) => ({ user: { id: "u1" }, ...(role ? { scope: { role } } : {}) });
const call = () => GET(new Request("http://localhost/api/billing/status"));

beforeEach(() => {
  jest.clearAllMocks();
  process.env = { ...ORIGINAL };
  delete process.env.STRIPE_SECRET_KEY;
  process.env.BILLING_ENFORCEMENT_ENABLED = "true";
  process.env.BILLING_GRANDFATHER_UNTIL = "2026-01-01";
  mockRequireSession.mockResolvedValue(session());
  mockGetBillingAccount.mockResolvedValue({ createdAt: new Date("2026-12-01"), subscription: null, documentsThisMonth: 8 });
  mockGetSubscriptionByUser.mockResolvedValue(null);
});
afterAll(() => {
  process.env = ORIGINAL;
});

describe("GET /api/billing/status", () => {
  it("401 without a session", async () => {
    mockRequireSession.mockResolvedValue(null);
    expect((await call()).status).toBe(401);
  });

  it("works with no Stripe key: configured false, never 503, no-store", async () => {
    const res = await call();
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    const body = await res.json();
    expect(body).toMatchObject({
      configured: false,
      enforcement: true,
      canManage: true,
      hasCustomer: false,
      state: "free",
      plan: "free",
      usage: { documents: { used: 8, limit: 15 } },
      limitReached: false,
    });
    expect(JSON.stringify(body)).not.toMatch(/sk_|price_|whsec_/);
  });

  it.each(["accountant", "viewer"])("is readable by the %s role but canManage is false", async (role) => {
    mockRequireSession.mockResolvedValue(session(role));
    const res = await call();
    expect(res.status).toBe(200);
    expect((await res.json()).canManage).toBe(false);
  });

  it.each(["owner", "admin"])("%s can manage", async (role) => {
    mockRequireSession.mockResolvedValue(session(role));
    expect((await (await call()).json()).canManage).toBe(true);
  });

  it("reports an active subscription and the stored customer", async () => {
    mockGetBillingAccount.mockResolvedValue({
      createdAt: new Date("2026-12-01"),
      subscription: { plan: "pro", status: "active", interval: "yearly", currentPeriodEnd: new Date("2027-12-04T00:00:00Z") },
      documentsThisMonth: 40,
    });
    mockGetSubscriptionByUser.mockResolvedValue({ stripeCustomerId: "cus_1" });
    const body = await (await call()).json();
    expect(body).toMatchObject({ state: "active", plan: "pro", interval: "yearly", hasCustomer: true });
    expect(body.usage.documents).toEqual({ used: 40, limit: null });
  });

  it("404 when the account row does not exist", async () => {
    mockGetBillingAccount.mockResolvedValue(null);
    expect((await call()).status).toBe(404);
  });
});
