// lib/billing/plans.ts
// Single source for subscription plans: ids, NET HUF prices (27% ÁFA is added
// on top) and limits. Proposed values from docs/plans/2026-12-05-pricing-and-stripe.md;
// the owner delegated the price decision. `null` = unlimited.
//
// Stripe Price ids are NEVER hard-coded: they come from env vars
// (STRIPE_PRICE_<PLAN>_<INTERVAL>), set by the owner in Vercel.

export const PLAN_IDS = ["free", "alap", "pro", "uzlet"] as const;
export type PlanId = (typeof PLAN_IDS)[number];
export type PaidPlanId = Exclude<PlanId, "free">;
export const BILLING_INTERVALS = ["monthly", "yearly"] as const;
export type BillingInterval = (typeof BILLING_INTERVALS)[number];

export type PlanLimits = {
  /** Invoices + receipts + proformas per calendar month. */
  documentsPerMonth: number | null;
  users: number | null;
  billingAccounts: number | null;
  aiMessagesPerMonth: number | null;
  api: boolean;
  bankMatching: boolean;
  webshopShops: number;
};

export type Plan = {
  id: PlanId;
  /** Net HUF. */
  price: { monthly: number; yearly: number };
  limits: PlanLimits;
};

export const PLANS: Record<PlanId, Plan> = {
  free: {
    id: "free",
    price: { monthly: 0, yearly: 0 },
    limits: { documentsPerMonth: 15, users: 1, billingAccounts: 1, aiMessagesPerMonth: 20, api: false, bankMatching: false, webshopShops: 0 },
  },
  alap: {
    id: "alap",
    price: { monthly: 2990, yearly: 29900 },
    limits: { documentsPerMonth: null, users: 2, billingAccounts: 1, aiMessagesPerMonth: 100, api: false, bankMatching: false, webshopShops: 0 },
  },
  pro: {
    id: "pro",
    price: { monthly: 5990, yearly: 59900 },
    limits: { documentsPerMonth: null, users: 5, billingAccounts: 3, aiMessagesPerMonth: 500, api: true, bankMatching: true, webshopShops: 1 },
  },
  uzlet: {
    id: "uzlet",
    price: { monthly: 11990, yearly: 119900 },
    limits: { documentsPerMonth: null, users: null, billingAccounts: 10, aiMessagesPerMonth: 2000, api: true, bankMatching: true, webshopShops: 5 },
  },
};

export const isPlanId = (v: unknown): v is PlanId => (PLAN_IDS as readonly string[]).includes(v as string);
export const isPaidPlanId = (v: unknown): v is PaidPlanId => isPlanId(v) && v !== "free";
export const isBillingInterval = (v: unknown): v is BillingInterval => (BILLING_INTERVALS as readonly string[]).includes(v as string);

type Env = Record<string, string | undefined>;

const envName = (plan: PaidPlanId, interval: BillingInterval) =>
  `STRIPE_PRICE_${plan.toUpperCase()}_${interval.toUpperCase()}`;

export function getStripePriceId(plan: PlanId, interval: BillingInterval, env: Env = process.env): string | null {
  if (plan === "free") return null;
  return env[envName(plan, interval)]?.trim() || null;
}

export function planIdFromStripePrice(priceId: string | null | undefined, env: Env = process.env): { plan: PaidPlanId; interval: BillingInterval } | null {
  if (!priceId) return null;
  for (const plan of PLAN_IDS) {
    if (plan === "free") continue;
    for (const interval of BILLING_INTERVALS) {
      if (getStripePriceId(plan, interval, env) === priceId) return { plan, interval };
    }
  }
  return null;
}
