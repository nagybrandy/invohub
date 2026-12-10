import {
  billingEnforcementEnabled,
  canIssueDocument,
  canAddQuota,
  canUse,
  getPlan,
  type BillingAccount,
} from "@/lib/billing/entitlements";

const NOW = new Date("2026-12-10T10:00:00Z");
// Enforcement on, cut-off set: accounts created after 2026-12-01 are limited.
const on = { BILLING_ENFORCEMENT_ENABLED: "true", BILLING_GRANDFATHER_UNTIL: "2026-12-01" };
const acct = (over: Partial<BillingAccount> = {}): BillingAccount => ({
  createdAt: new Date("2026-12-05T00:00:00Z"),
  subscription: null,
  documentsThisMonth: 0,
  ...over,
});
const paid = (over = {}) => ({ plan: "pro" as const, status: "active", currentPeriodEnd: new Date("2027-01-01T00:00:00Z"), ...over });
const opts = { env: on, now: NOW };

describe("billingEnforcementEnabled", () => {
  it("defaults off", () => {
    expect(billingEnforcementEnabled({})).toBe(false);
    expect(billingEnforcementEnabled({ BILLING_ENFORCEMENT_ENABLED: "false" })).toBe(false);
    expect(billingEnforcementEnabled({ BILLING_ENFORCEMENT_ENABLED: "true" })).toBe(true);
  });
});

describe("getPlan", () => {
  it("is free with no subscription", () => {
    expect(getPlan(acct(), opts).id).toBe("free");
  });
  it("is the subscribed plan while active or trialing", () => {
    expect(getPlan(acct({ subscription: paid() }), opts).id).toBe("pro");
    expect(getPlan(acct({ subscription: paid({ status: "trialing" }) }), opts).id).toBe("pro");
  });
  it("keeps the paid plan for 7 days after a failed payment, then downgrades", () => {
    const pastDue = (since: string) => acct({ subscription: paid({ status: "past_due", pastDueSince: new Date(since) }) });
    expect(getPlan(pastDue("2026-12-03T10:00:01Z"), opts).id).toBe("pro");
    expect(getPlan(pastDue("2026-12-03T09:00:00Z"), opts).id).toBe("free");
  });
  it("is free once canceled or unpaid", () => {
    expect(getPlan(acct({ subscription: paid({ status: "canceled" }) }), opts).id).toBe("free");
    expect(getPlan(acct({ subscription: paid({ status: "unpaid" }) }), opts).id).toBe("free");
  });
  it("keeps a cancel-at-period-end plan until the period ends", () => {
    expect(getPlan(acct({ subscription: paid({ cancelAtPeriodEnd: true }) }), opts).id).toBe("pro");
    expect(getPlan(acct({ subscription: paid({ cancelAtPeriodEnd: true, currentPeriodEnd: new Date("2026-12-09T00:00:00Z") }) }), opts).id).toBe("free");
  });
});

describe("canIssueDocument", () => {
  const free = (n: number) => acct({ documentsThisMonth: n });
  it("allows everything when enforcement is off (today's behaviour)", () => {
    expect(canIssueDocument(free(500), "invoice", { env: {}, now: NOW })).toEqual({ allowed: true });
    expect(canIssueDocument(free(500), "invoice", { env: { BILLING_GRANDFATHER_UNTIL: "2026-12-01" }, now: NOW })).toEqual({ allowed: true });
  });
  it("allows the 15th and blocks the 16th on free", () => {
    expect(canIssueDocument(free(14), "invoice", opts).allowed).toBe(true);
    expect(canIssueDocument(free(15), "invoice", opts)).toEqual({ allowed: false, code: "planLimitReached", status: 402, limit: 15 });
  });
  it("blocks receipts, proformas and advances over the limit too", () => {
    for (const t of ["receipt", "proforma", "advance"]) {
      expect(canIssueDocument(free(15), t, opts).allowed).toBe(false);
    }
  });
  it("ALWAYS allows storno and helyesbítő over the limit", () => {
    expect(canIssueDocument(free(999), "storno", opts).allowed).toBe(true);
    expect(canIssueDocument(free(999), "modify", opts).allowed).toBe(true);
  });
  it("never blocks a paid plan", () => {
    expect(canIssueDocument(acct({ documentsThisMonth: 9999, subscription: paid() }), "invoice", opts).allowed).toBe(true);
  });
  it("never blocks a beta account created before BILLING_GRANDFATHER_UNTIL", () => {
    expect(canIssueDocument(acct({ documentsThisMonth: 9999, createdAt: new Date("2026-05-01") }), "invoice", opts).allowed).toBe(true);
    expect(getPlan(acct({ createdAt: new Date("2026-05-01") }), opts).limits.documentsPerMonth).toBeNull();
  });
  it("treats everyone as unlimited while BILLING_GRANDFATHER_UNTIL is unset", () => {
    const env = { BILLING_ENFORCEMENT_ENABLED: "true" };
    expect(canIssueDocument(free(9999), "invoice", { env, now: NOW }).allowed).toBe(true);
  });
});

describe("canAddQuota", () => {
  it("is always true when enforcement is off", () => {
    expect(canAddQuota(acct(), "users", 99, { env: {}, now: NOW })).toBe(true);
  });
  it("allows below the plan's count and refuses at it", () => {
    expect(canAddQuota(acct(), "users", 0, opts)).toBe(true);
    expect(canAddQuota(acct(), "users", 1, opts)).toBe(false);
    expect(canAddQuota(acct({ subscription: paid({ plan: "alap" }) }), "webshopShops", 0, opts)).toBe(false);
    expect(canAddQuota(acct({ subscription: paid() }), "webshopShops", 0, opts)).toBe(true);
    expect(canAddQuota(acct({ subscription: paid() }), "billingAccounts", 3, opts)).toBe(false);
  });
  it("reads the monthly AI-message limit for aiMessages", () => {
    expect(canAddQuota(acct(), "aiMessages", 19, opts)).toBe(true);
    expect(canAddQuota(acct(), "aiMessages", 20, opts)).toBe(false);
    expect(canAddQuota(acct({ subscription: paid() }), "aiMessages", 499, opts)).toBe(true);
  });
  it("treats a null limit as unlimited", () => {
    expect(canAddQuota(acct({ subscription: paid({ plan: "uzlet" }) }), "users", 500, opts)).toBe(true);
  });
});

describe("canUse", () => {
  it("is always true when enforcement is off", () => {
    expect(canUse(acct(), "api", { env: {}, now: NOW })).toBe(true);
  });
  it("gates api and bankMatching by plan", () => {
    expect(canUse(acct(), "api", opts)).toBe(false);
    expect(canUse(acct({ subscription: paid({ plan: "alap" }) }), "bankMatching", opts)).toBe(false);
    expect(canUse(acct({ subscription: paid() }), "api", opts)).toBe(true);
    expect(canUse(acct({ subscription: paid() }), "bankMatching", opts)).toBe(true);
  });
});
