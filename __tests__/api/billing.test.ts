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

const mockStore = { getSubscriptionByUser: jest.fn(), saveSubscription: jest.fn() };
jest.mock("@/lib/billing/store", () => ({
  getSubscriptionByUser: (...a: unknown[]) => mockStore.getSubscriptionByUser(...a),
  saveSubscription: (...a: unknown[]) => mockStore.saveSubscription(...a),
}));

const mockStripe = {
  customers: { create: jest.fn() },
  checkout: { sessions: { create: jest.fn(), list: jest.fn(), expire: jest.fn() } },
  subscriptions: { list: jest.fn() },
  billingPortal: { sessions: { create: jest.fn() } },
  webhooks: { constructEvent: jest.fn() },
};
jest.mock("@/lib/billing/stripe-client", () => ({
  ...jest.requireActual("@/lib/billing/stripe-client"),
  getStripe: () => mockGetStripe(),
  stripeOrResponse: () => {
    const actual = jest.requireActual("@/lib/billing/stripe-client");
    try {
      return { stripe: mockGetStripe() };
    } catch (e) {
      if (actual.isBillingNotConfiguredError(e)) return { response: actual.notConfiguredResponse() };
      throw e;
    }
  },
}));

const mockGetStripe = jest.fn();
const mockHandle = jest.fn();
jest.mock("@/lib/billing/webhook", () => ({ handleStripeEvent: (...a: unknown[]) => mockHandle(...a) }));

import { POST as checkout } from "@/app/api/billing/checkout+api";
import { POST as portal } from "@/app/api/billing/portal+api";
import { POST as webhook } from "@/app/api/stripe/webhook+api";

const ORIGINAL = { ...process.env };
const session = (role?: string) => ({ user: { id: "u1", email: "a@example.com" }, ...(role ? { scope: { role } } : {}) });
const req = (path: string, body: unknown = {}, headers: Record<string, string> = {}) =>
  new Request(`http://localhost${path}`, { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body), headers });

beforeEach(() => {
  jest.clearAllMocks();
  process.env = { ...ORIGINAL };
  process.env.STRIPE_SECRET_KEY = "sk_test_fake";
  process.env.STRIPE_WEBHOOK_SECRET = "whsec_fake";
  process.env.STRIPE_PRICE_PRO_MONTHLY = "price_fake_pro_m";
  mockGetStripe.mockReturnValue(mockStripe);
  mockRequireSession.mockResolvedValue(session());
  mockStore.getSubscriptionByUser.mockResolvedValue(null);
  mockStripe.customers.create.mockResolvedValue({ id: "cus_new" });
  mockStripe.subscriptions.list.mockResolvedValue({ data: [] });
  mockStripe.checkout.sessions.list.mockResolvedValue({ data: [] });
  mockStripe.checkout.sessions.expire.mockResolvedValue({});
  mockStripe.checkout.sessions.create.mockResolvedValue({ url: "https://checkout.stripe.test/s/1" });
  mockStripe.billingPortal.sessions.create.mockResolvedValue({ url: "https://portal.stripe.test/p/1" });
});
afterAll(() => {
  process.env = ORIGINAL;
});

describe("POST /api/billing/checkout", () => {
  it("503 billingNotConfigured without Stripe env", async () => {
    delete process.env.STRIPE_SECRET_KEY;
    const res = await checkout(req("/api/billing/checkout", { plan: "pro", interval: "monthly" }));
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ code: "billingNotConfigured" });
  });

  it("503 billingNotConfigured without the webhook secret, so a payment can never go unrecorded", async () => {
    delete process.env.STRIPE_WEBHOOK_SECRET;
    const res = await checkout(req("/api/billing/checkout", { plan: "pro", interval: "monthly" }));
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ code: "billingNotConfigured" });
    expect(mockStripe.checkout.sessions.create).not.toHaveBeenCalled();
  });

  it("401 without a session", async () => {
    mockRequireSession.mockResolvedValue(null);
    expect((await checkout(req("/api/billing/checkout", { plan: "pro", interval: "monthly" }))).status).toBe(401);
  });

  it.each(["accountant", "viewer"])("403 for the %s role", async (role) => {
    mockRequireSession.mockResolvedValue(session(role));
    const res = await checkout(req("/api/billing/checkout", { plan: "pro", interval: "monthly" }));
    expect(res.status).toBe(403);
    expect(mockStripe.checkout.sessions.create).not.toHaveBeenCalled();
  });

  it.each(["owner", "admin"])("lets the %s role start checkout", async (role) => {
    mockRequireSession.mockResolvedValue(session(role));
    const res = await checkout(req("/api/billing/checkout", { plan: "pro", interval: "monthly" }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ url: "https://checkout.stripe.test/s/1" });
  });

  it("creates a subscription-mode session with the env price and the account reference", async () => {
    await checkout(req("/api/billing/checkout", { plan: "pro", interval: "monthly" }));
    expect(mockStripe.customers.create).toHaveBeenCalledWith(expect.objectContaining({ metadata: { userId: "u1" } }));
    expect(mockStore.saveSubscription).toHaveBeenCalledWith("u1", "cus_new", {});
    expect(mockStripe.checkout.sessions.create).toHaveBeenCalledWith(
      expect.objectContaining({
        mode: "subscription",
        customer: "cus_new",
        client_reference_id: "u1",
        line_items: [{ price: "price_fake_pro_m", quantity: 1 }],
        metadata: { userId: "u1", plan: "pro", interval: "monthly" },
        subscription_data: { metadata: { userId: "u1", plan: "pro", interval: "monthly" } },
      }),
      expect.anything()
    );
  });

  it("reuses the existing Stripe customer", async () => {
    mockStore.getSubscriptionByUser.mockResolvedValue({ stripeCustomerId: "cus_old" });
    await checkout(req("/api/billing/checkout", { plan: "pro", interval: "monthly" }));
    expect(mockStripe.customers.create).not.toHaveBeenCalled();
    expect(mockStripe.checkout.sessions.create).toHaveBeenCalledWith(expect.objectContaining({ customer: "cus_old" }), expect.anything());
  });

  it.each(["active", "trialing"])("409 alreadySubscribed (pointing to the portal) when a %s subscription exists", async (status) => {
    mockStore.getSubscriptionByUser.mockResolvedValue({ stripeCustomerId: "cus_old", status, plan: "pro" });
    const res = await checkout(req("/api/billing/checkout", { plan: "pro", interval: "monthly" }));
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "alreadySubscribed", portalEndpoint: "/api/billing/portal" });
    expect(mockStripe.checkout.sessions.create).not.toHaveBeenCalled();
  });

  it.each(["past_due", "unpaid"])("409 alreadySubscribed for a %s subscription (portal, not a second subscription)", async (status) => {
    mockStore.getSubscriptionByUser.mockResolvedValue({ stripeCustomerId: "cus_old", status, plan: "pro" });
    const res = await checkout(req("/api/billing/checkout", { plan: "pro", interval: "monthly" }));
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "alreadySubscribed" });
    expect(mockStripe.checkout.sessions.create).not.toHaveBeenCalled();
  });

  describe("duplicate-subscription guards", () => {
    const pro = () => checkout(req("/api/billing/checkout", { plan: "pro", interval: "monthly" }));
    beforeEach(() => {
      mockStore.getSubscriptionByUser.mockResolvedValue({ stripeCustomerId: "cus_old", status: "canceled", plan: "free" });
    });

    it.each(["active", "trialing", "past_due", "unpaid", "incomplete"])("409 when Stripe still lists a %s subscription (webhook has not reached our DB yet)", async (status) => {
      mockStripe.subscriptions.list.mockResolvedValue({ data: [{ id: "sub_x", status }] });
      const res = await pro();
      expect(mockStripe.subscriptions.list).toHaveBeenCalledWith(expect.objectContaining({ customer: "cus_old" }));
      expect(res.status).toBe(409);
      expect(await res.json()).toMatchObject({ code: "alreadySubscribed" });
      expect(mockStripe.checkout.sessions.create).not.toHaveBeenCalled();
    });

    it("ignores canceled / incomplete_expired Stripe subscriptions", async () => {
      mockStripe.subscriptions.list.mockResolvedValue({ data: [{ id: "a", status: "canceled" }, { id: "b", status: "incomplete_expired" }] });
      expect((await pro()).status).toBe(200);
    });

    it("does not ask Stripe about subscriptions for a brand-new customer", async () => {
      mockStore.getSubscriptionByUser.mockResolvedValue(null);
      await pro();
      expect(mockStripe.subscriptions.list).not.toHaveBeenCalled();
    });

    it("reuses an open Checkout session for the same plan and interval", async () => {
      mockStripe.checkout.sessions.list.mockResolvedValue({
        data: [{ id: "cs_open", url: "https://checkout.stripe.test/open", metadata: { plan: "pro", interval: "monthly" } }],
      });
      const res = await pro();
      expect(await res.json()).toEqual({ url: "https://checkout.stripe.test/open" });
      expect(mockStripe.checkout.sessions.create).not.toHaveBeenCalled();
      expect(mockStripe.checkout.sessions.expire).not.toHaveBeenCalled();
    });

    it("expires open sessions for a different plan before creating the new one", async () => {
      mockStripe.checkout.sessions.list.mockResolvedValue({
        data: [{ id: "cs_other", url: "u", metadata: { plan: "alap", interval: "yearly" } }],
      });
      await pro();
      expect(mockStripe.checkout.sessions.expire).toHaveBeenCalledWith("cs_other");
      expect(mockStripe.checkout.sessions.create).toHaveBeenCalled();
    });

    it("passes an idempotency key derived from account, price and a time bucket", async () => {
      await pro();
      await pro();
      const keys = mockStripe.checkout.sessions.create.mock.calls.map((c) => (c[1] as { idempotencyKey: string }).idempotencyKey);
      expect(keys[0]).toMatch(/^checkout:u1:price_fake_pro_m:\d+$/);
      expect(keys[1]).toBe(keys[0]);
    });
  });

  it("returns to the subscription page with a success or cancel flag", async () => {
    await checkout(req("/api/billing/checkout", { plan: "pro", interval: "monthly" }));
    expect(mockStripe.checkout.sessions.create).toHaveBeenCalledWith(
      expect.objectContaining({
        success_url: "http://localhost/settings/subscription?billing=success",
        cancel_url: "http://localhost/settings/subscription?billing=cancelled",
      }),
      expect.anything()
    );
  });

  it("allows checkout again once the previous subscription is canceled", async () => {
    mockStore.getSubscriptionByUser.mockResolvedValue({ stripeCustomerId: "cus_old", status: "canceled", plan: "free" });
    expect((await checkout(req("/api/billing/checkout", { plan: "pro", interval: "monthly" }))).status).toBe(200);
  });

  it("400 for the free plan, an unknown plan or a bad interval", async () => {
    for (const body of [{ plan: "free", interval: "monthly" }, { plan: "gold", interval: "monthly" }, { plan: "pro", interval: "weekly" }]) {
      expect((await checkout(req("/api/billing/checkout", body))).status).toBe(400);
    }
  });

  it("503 billingNotConfigured when that plan's price id is not set", async () => {
    const res = await checkout(req("/api/billing/checkout", { plan: "uzlet", interval: "yearly" }));
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ code: "billingNotConfigured" });
  });
});

describe("stripe module cannot be loaded", () => {
  const broken = () => {
    const { BillingNotConfiguredError } = jest.requireActual("@/lib/billing/stripe-client");
    mockGetStripe.mockImplementation(() => {
      throw new BillingNotConfiguredError();
    });
  };

  it("checkout answers 503 billingNotConfigured", async () => {
    broken();
    const res = await checkout(req("/api/billing/checkout", { plan: "pro", interval: "monthly" }));
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ code: "billingNotConfigured" });
  });

  it("portal answers 503 billingNotConfigured", async () => {
    broken();
    mockStore.getSubscriptionByUser.mockResolvedValue({ stripeCustomerId: "cus_old" });
    expect((await portal(req("/api/billing/portal"))).status).toBe(503);
  });

  it("webhook answers 503 billingNotConfigured", async () => {
    broken();
    expect((await webhook(req("/api/stripe/webhook", "{}", { "stripe-signature": "x" }))).status).toBe(503);
  });
});

describe("POST /api/billing/portal", () => {
  it("returns to the subscription page", async () => {
    mockStore.getSubscriptionByUser.mockResolvedValue({ stripeCustomerId: "cus_old" });
    await portal(req("/api/billing/portal"));
    expect(mockStripe.billingPortal.sessions.create).toHaveBeenCalledWith(
      expect.objectContaining({ return_url: "http://localhost/settings/subscription?billing=portal" })
    );
  });

  it("503 billingNotConfigured without Stripe env", async () => {
    delete process.env.STRIPE_SECRET_KEY;
    expect((await portal(req("/api/billing/portal"))).status).toBe(503);
  });

  it("403 for accountant/viewer", async () => {
    mockRequireSession.mockResolvedValue(session("accountant"));
    expect((await portal(req("/api/billing/portal"))).status).toBe(403);
  });

  it("404 noSubscription when the account never had a Stripe customer", async () => {
    const res = await portal(req("/api/billing/portal"));
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ code: "noSubscription" });
  });

  it("returns the portal url for the account's customer", async () => {
    mockStore.getSubscriptionByUser.mockResolvedValue({ stripeCustomerId: "cus_old" });
    const res = await portal(req("/api/billing/portal"));
    expect(await res.json()).toEqual({ url: "https://portal.stripe.test/p/1" });
    expect(mockStripe.billingPortal.sessions.create).toHaveBeenCalledWith(expect.objectContaining({ customer: "cus_old" }));
  });
});

describe("POST /api/stripe/webhook", () => {
  it("503 billingNotConfigured without Stripe env", async () => {
    delete process.env.STRIPE_WEBHOOK_SECRET;
    const res = await webhook(req("/api/stripe/webhook", "{}", { "stripe-signature": "t=1,v1=x" }));
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ code: "billingNotConfigured" });
  });

  it("400 when the signature header is missing", async () => {
    expect((await webhook(req("/api/stripe/webhook", "{}"))).status).toBe(400);
    expect(mockHandle).not.toHaveBeenCalled();
  });

  it("400 when the signature does not verify, and processes nothing", async () => {
    mockStripe.webhooks.constructEvent.mockImplementation(() => {
      throw new Error("No signatures found matching the expected signature");
    });
    const res = await webhook(req("/api/stripe/webhook", "{}", { "stripe-signature": "bad" }));
    expect(res.status).toBe(400);
    expect(mockHandle).not.toHaveBeenCalled();
  });

  it("verifies against the RAW body with the env secret, then handles the event", async () => {
    const event = { id: "evt_1", type: "invoice.paid", data: { object: {} } };
    mockStripe.webhooks.constructEvent.mockReturnValue(event);
    mockHandle.mockResolvedValue("processed");
    const raw = '{"id":"evt_1",  "type":"invoice.paid"}';
    const res = await webhook(req("/api/stripe/webhook", raw, { "stripe-signature": "t=1,v1=ok" }));
    expect(mockStripe.webhooks.constructEvent).toHaveBeenCalledWith(raw, "t=1,v1=ok", "whsec_fake");
    expect(mockHandle).toHaveBeenCalledWith(event);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ received: true, result: "processed" });
  });

  it("200 for a duplicate event (a no-op)", async () => {
    mockStripe.webhooks.constructEvent.mockReturnValue({ id: "evt_1", type: "invoice.paid", data: { object: {} } });
    mockHandle.mockResolvedValue("duplicate");
    const res = await webhook(req("/api/stripe/webhook", "{}", { "stripe-signature": "ok" }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ received: true, result: "duplicate" });
  });

  it("500 when handling fails, so Stripe retries", async () => {
    mockStripe.webhooks.constructEvent.mockReturnValue({ id: "evt_1", type: "invoice.paid", data: { object: {} } });
    mockHandle.mockRejectedValue(new Error("db down"));
    const res = await webhook(req("/api/stripe/webhook", "{}", { "stripe-signature": "ok" }));
    expect(res.status).toBe(500);
  });
});

describe("return URL base", () => {
  const go = () => checkout(new Request("http://evil.example/api/billing/checkout", { method: "POST", body: JSON.stringify({ plan: "pro", interval: "monthly" }) }));
  it("in production uses BETTER_AUTH_URL, never the request origin", async () => {
    (process.env as Record<string, string>).NODE_ENV = "production";
    process.env.BETTER_AUTH_URL = "https://app.invohub.test/";
    await go();
    expect(mockStripe.checkout.sessions.create).toHaveBeenCalledWith(
      expect.objectContaining({ success_url: "https://app.invohub.test/settings/subscription?billing=success" }),
      expect.anything()
    );
  });
  it("in production with no env at all uses https://www.invohub.hu, never the request", async () => {
    (process.env as Record<string, string>).NODE_ENV = "production";
    delete process.env.BETTER_AUTH_URL;
    delete process.env.EXPO_PUBLIC_AUTH_BASE_URL;
    await go();
    expect(mockStripe.checkout.sessions.create).toHaveBeenCalledWith(
      expect.objectContaining({ success_url: "https://www.invohub.hu/settings/subscription?billing=success" }),
      expect.anything()
    );
  });
  it("in production the portal also uses the canonical host", async () => {
    (process.env as Record<string, string>).NODE_ENV = "production";
    delete process.env.BETTER_AUTH_URL;
    delete process.env.EXPO_PUBLIC_AUTH_BASE_URL;
    mockStore.getSubscriptionByUser.mockResolvedValue({ stripeCustomerId: "cus_old" });
    expect((await portal(req("/api/billing/portal"))).status).not.toBe(503);
  });
  it("in development falls back to the request origin", async () => {
    (process.env as Record<string, string>).NODE_ENV = "development";
    delete process.env.BETTER_AUTH_URL;
    delete process.env.EXPO_PUBLIC_AUTH_BASE_URL;
    await go();
    expect(mockStripe.checkout.sessions.create).toHaveBeenCalledWith(
      expect.objectContaining({ success_url: "http://evil.example/settings/subscription?billing=success" }),
      expect.anything()
    );
  });
});
