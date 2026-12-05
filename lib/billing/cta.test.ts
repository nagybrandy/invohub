import { ctaFor, currentPlanAction } from "@/lib/billing/cta";
import type { BillingStatus } from "@/lib/billing/view";

const base: BillingStatus = {
  configured: true,
  purchasable: { alap: { monthly: true, yearly: true }, pro: { monthly: true, yearly: false }, uzlet: { monthly: false, yearly: false } },
  enforcement: true,
  canManage: true,
  hasCustomer: false,
  state: "free",
  plan: "free",
  subscribedPlan: null,
  interval: null,
  currentPeriodEnd: null,
  graceEndsAt: null,
  grandfatherEndsAt: null,
  usage: { documents: { used: 0, limit: 15 } },
  periodResetsAt: "2027-01-01T00:00:00.000Z",
  limitReached: false,
};
const s = (over: Partial<BillingStatus> = {}): BillingStatus => ({ ...base, ...over });

describe("ctaFor", () => {
  it("free account: checkout for purchasable plans, 'soon' otherwise, current for free", () => {
    expect(ctaFor(s(), "free", "monthly", false)).toBe("current");
    expect(ctaFor(s(), "alap", "monthly", false)).toBe("choose");
    expect(ctaFor(s(), "pro", "yearly", false)).toBe("soon");
    expect(ctaFor(s(), "uzlet", "monthly", false)).toBe("soon");
  });
  it("stripe not configured: every paid plan is 'soon', never a button", () => {
    const st = s({ configured: false, purchasable: { alap: { monthly: false, yearly: false }, pro: { monthly: false, yearly: false }, uzlet: { monthly: false, yearly: false } } });
    expect(ctaFor(st, "alap", "monthly", false)).toBe("soon");
    expect(ctaFor(st, "pro", "monthly", false)).toBe("soon");
  });
  it("read-only roles and native never get a CTA", () => {
    expect(ctaFor(s({ canManage: false }), "alap", "monthly", false)).toBe("none");
    expect(ctaFor(s({ canManage: false }), "free", "monthly", false)).toBe("none");
    expect(ctaFor(s(), "alap", "monthly", true)).toBe("none");
  });
  it("no status: no CTA", () => {
    expect(ctaFor(null, "alap", "monthly", false)).toBe("none");
  });
  it("subscribed accounts change plan in the portal, not in checkout", () => {
    const active = s({ state: "active", plan: "pro", subscribedPlan: "pro", hasCustomer: true });
    expect(ctaFor(active, "pro", "monthly", false)).toBe("current");
    expect(ctaFor(active, "alap", "monthly", false)).toBe("portal");
    expect(ctaFor(active, "free", "monthly", false)).toBe("portal");
    for (const state of ["canceling", "pastDueGrace", "pastDueExpired"] as const) {
      expect(ctaFor(s({ state, subscribedPlan: "pro", hasCustomer: true }), "alap", "monthly", false)).toBe("portal");
    }
  });
  it("a subscribed account without a stored customer gets no portal button", () => {
    expect(ctaFor(s({ state: "active", plan: "pro", subscribedPlan: "pro", hasCustomer: false }), "alap", "monthly", false)).toBe("none");
  });
});

describe("unconfigured Stripe", () => {
  const sub = s({ state: "active", plan: "pro", subscribedPlan: "pro", hasCustomer: true, configured: false });
  it("never offers a portal or manage button", () => {
    expect(ctaFor(sub, "alap", "monthly", false)).toBe("none");
    expect(currentPlanAction(sub)).toBe("none");
    expect(currentPlanAction({ ...sub, state: "canceling" })).toBe("none");
    expect(currentPlanAction({ ...sub, state: "pastDueGrace" })).toBe("none");
  });
});

describe("currentPlanAction", () => {
  it("maps states to the card's action", () => {
    expect(currentPlanAction(s())).toBe("compare");
    expect(currentPlanAction(s({ state: "grandfathered" }))).toBe("viewPlans");
    expect(currentPlanAction(s({ state: "active", hasCustomer: true }))).toBe("manage");
    expect(currentPlanAction(s({ state: "canceling", hasCustomer: true }))).toBe("resume");
    expect(currentPlanAction(s({ state: "pastDueGrace", hasCustomer: true }))).toBe("updatePayment");
    expect(currentPlanAction(s({ state: "pastDueExpired", hasCustomer: true }))).toBe("updatePayment");
  });
  it("is none for read-only roles and when there is no Stripe customer to manage", () => {
    expect(currentPlanAction(s({ state: "active", canManage: false, hasCustomer: true }))).toBe("none");
    expect(currentPlanAction(s({ state: "active", hasCustomer: false }))).toBe("none");
    expect(currentPlanAction(s({ canManage: false }))).toBe("none");
  });
});
