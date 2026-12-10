import { deriveBillingView } from "@/lib/billing/view";
import { isGrandfathered, type BillingAccount } from "@/lib/billing/entitlements";

const NOW = new Date("2026-12-10T10:00:00Z");
const limited = { BILLING_ENFORCEMENT_ENABLED: "true", BILLING_GRANDFATHER_UNTIL: "2026-12-01" };
const acct = (over: Partial<BillingAccount> = {}): BillingAccount => ({
  createdAt: new Date("2026-12-05T00:00:00Z"),
  subscription: null,
  documentsThisMonth: 8,
  ...over,
});
const sub = (over = {}) => ({
  plan: "pro" as const,
  status: "active",
  interval: "monthly" as const,
  currentPeriodEnd: new Date("2027-01-04T00:00:00Z"),
  cancelAtPeriodEnd: false,
  ...over,
});
const view = (a: BillingAccount, env: Record<string, string | undefined> = limited, extra = {}) =>
  deriveBillingView(a, { env, now: NOW, canManage: true, hasCustomer: false, ...extra });

describe("deriveBillingView AI-message usage", () => {
  it("reports the month's AI messages against the plan's limit when counted", () => {
    expect(view(acct(), limited, { aiMessagesUsed: 4 }).usage.aiMessages).toEqual({ used: 4, limit: 20 });
    expect(view(acct({ subscription: sub() }), limited, { aiMessagesUsed: 4 }).usage.aiMessages).toEqual({ used: 4, limit: 500 });
  });
  it("leaves it out when it was not counted", () => {
    expect(view(acct()).usage.aiMessages).toBeUndefined();
  });
});

describe("deriveBillingView states", () => {
  it("free", () => {
    const v = view(acct());
    expect(v.state).toBe("free");
    expect(v.plan).toBe("free");
    expect(v.usage.documents).toEqual({ used: 8, limit: 15 });
    expect(v.limitReached).toBe(false);
  });
  it("active monthly and yearly", () => {
    expect(view(acct({ subscription: sub() })).state).toBe("active");
    const y = view(acct({ subscription: sub({ interval: "yearly" }) }));
    expect(y.state).toBe("active");
    expect(y.interval).toBe("yearly");
    expect(y.plan).toBe("pro");
    expect(y.usage.documents.limit).toBeNull();
    expect(y.currentPeriodEnd).toBe("2027-01-04T00:00:00.000Z");
  });
  it("canceling until period end, then free", () => {
    expect(view(acct({ subscription: sub({ cancelAtPeriodEnd: true }) })).state).toBe("canceling");
    const over = view(acct({ subscription: sub({ cancelAtPeriodEnd: true, currentPeriodEnd: new Date("2026-12-10T10:00:00Z") }) }));
    expect(over.state).toBe("free");
  });
  it("past due: grace boundary at exactly 7 days", () => {
    const at = (iso: string) => view(acct({ subscription: sub({ status: "past_due", pastDueSince: new Date(iso) }) }));
    const inside = at("2026-12-03T10:00:01Z");
    expect(inside.state).toBe("pastDueGrace");
    expect(inside.plan).toBe("pro");
    expect(inside.graceEndsAt).toBe("2026-12-10T10:00:01.000Z");
    const expired = at("2026-12-03T10:00:00Z");
    expect(expired.state).toBe("pastDueExpired");
    expect(expired.plan).toBe("free");
    expect(expired.subscribedPlan).toBe("pro");
  });
  it("unpaid is pastDueExpired", () => {
    expect(view(acct({ subscription: sub({ status: "unpaid" }) })).state).toBe("pastDueExpired");
  });
  it("canceled subscription falls to free", () => {
    expect(view(acct({ subscription: sub({ status: "canceled" }) })).state).toBe("free");
  });
  it("grandfathered when created before the cut-off or when unset/unparseable", () => {
    const old = acct({ createdAt: new Date("2026-01-01T00:00:00Z") });
    expect(view(old).state).toBe("grandfathered");
    expect(view(acct(), {}).state).toBe("grandfathered");
    expect(view(acct(), { BILLING_GRANDFATHER_UNTIL: "garbage" }).state).toBe("grandfathered");
    expect(view(old).usage.documents.limit).toBeNull();
    expect(view(old).grandfatherEndsAt).toBeNull();
  });
  it("a paid subscription beats grandfathering", () => {
    expect(view(acct({ createdAt: new Date("2026-01-01T00:00:00Z"), subscription: sub() })).state).toBe("active");
  });
});

describe("deriveBillingView flags", () => {
  it("enforcement off is reported and never limitReached", () => {
    const v = view(acct({ documentsThisMonth: 99 }), { BILLING_GRANDFATHER_UNTIL: "2026-12-01" });
    expect(v.enforcement).toBe(false);
    expect(v.limitReached).toBe(false);
    expect(v.usage.documents).toEqual({ used: 99, limit: 15 });
  });
  it("limitReached at the limit with enforcement on", () => {
    expect(view(acct({ documentsThisMonth: 15 })).limitReached).toBe(true);
    expect(view(acct({ documentsThisMonth: 14 })).limitReached).toBe(false);
  });
  it("configured and purchasable come from env price ids", () => {
    expect(view(acct()).configured).toBe(false);
    expect(view(acct()).purchasable.pro.monthly).toBe(false);
    const v = view(acct(), { ...limited, STRIPE_SECRET_KEY: "sk_test_fake", STRIPE_WEBHOOK_SECRET: "whsec_x", STRIPE_PRICE_PRO_MONTHLY: "price_x" });
    expect(v.configured).toBe(true);
    expect(v.purchasable.pro.monthly).toBe(true);
    expect(v.purchasable.pro.yearly).toBe(false);
    const noKey = view(acct(), { ...limited, STRIPE_PRICE_PRO_MONTHLY: "price_x" });
    expect(noKey.purchasable.pro.monthly).toBe(false);
  });
  it("nothing is purchasable without the webhook secret (a paid plan would never activate)", () => {
    const v = view(acct(), { ...limited, STRIPE_SECRET_KEY: "sk_test_fake", STRIPE_PRICE_PRO_MONTHLY: "price_x" });
    // Reported as not configured, so the screen shows the notConfigured banner, not a Stripe hand-off note.
    expect(v.configured).toBe(false);
    expect(v.purchasable.pro.monthly).toBe(false);
  });
  it("passes canManage, hasCustomer and the Budapest reset", () => {
    const v = view(acct(), limited, { canManage: false, hasCustomer: true });
    expect(v.canManage).toBe(false);
    expect(v.hasCustomer).toBe(true);
    expect(v.periodResetsAt).toBe("2026-12-31T23:00:00.000Z");
  });
});

describe("isGrandfathered", () => {
  it("is exported", () => {
    expect(isGrandfathered(acct(), {})).toBe(true);
  });
});
