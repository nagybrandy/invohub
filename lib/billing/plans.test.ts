import { PLANS, PLAN_IDS, getStripePriceId, planIdFromStripePrice } from "@/lib/billing/plans";

describe("plans", () => {
  it("lists the four plans in order", () => {
    expect(PLAN_IDS).toEqual(["free", "alap", "pro", "uzlet"]);
  });

  it("uses the proposed net HUF prices (yearly = 10 months)", () => {
    expect(PLANS.free.price).toEqual({ monthly: 0, yearly: 0 });
    expect(PLANS.alap.price).toEqual({ monthly: 2990, yearly: 29900 });
    expect(PLANS.pro.price).toEqual({ monthly: 5990, yearly: 59900 });
    expect(PLANS.uzlet.price).toEqual({ monthly: 11990, yearly: 119900 });
  });

  it("limits free to 15 documents a month, every paid plan unlimited", () => {
    expect(PLANS.free.limits.documentsPerMonth).toBe(15);
    for (const id of ["alap", "pro", "uzlet"] as const) expect(PLANS[id].limits.documentsPerMonth).toBeNull();
  });

  it("carries users, billing accounts, AI, api, bank matching and webshop limits", () => {
    expect(PLANS.free.limits).toMatchObject({ users: 1, billingAccounts: 1, aiMessagesPerMonth: 20, api: false, bankMatching: false, webshopShops: 0 });
    expect(PLANS.alap.limits).toMatchObject({ users: 2, billingAccounts: 1, aiMessagesPerMonth: 100, api: false });
    expect(PLANS.pro.limits).toMatchObject({ users: 5, billingAccounts: 3, aiMessagesPerMonth: 500, api: true, bankMatching: true, webshopShops: 1 });
    expect(PLANS.uzlet.limits).toMatchObject({ users: null, billingAccounts: 10, aiMessagesPerMonth: 2000, api: true, bankMatching: true, webshopShops: 5 });
  });

  it("reads Stripe price ids from env only", () => {
    const env = { STRIPE_PRICE_PRO_YEARLY: "price_fake_pro_y", STRIPE_PRICE_ALAP_MONTHLY: "price_fake_alap_m" };
    expect(getStripePriceId("pro", "yearly", env)).toBe("price_fake_pro_y");
    expect(getStripePriceId("uzlet", "monthly", env)).toBeNull();
    expect(getStripePriceId("free", "monthly", env)).toBeNull();
  });

  it("maps a Stripe price id back to plan + interval", () => {
    const env = { STRIPE_PRICE_PRO_YEARLY: "price_fake_pro_y" };
    expect(planIdFromStripePrice("price_fake_pro_y", env)).toEqual({ plan: "pro", interval: "yearly" });
    expect(planIdFromStripePrice("nope", env)).toBeNull();
  });
});
