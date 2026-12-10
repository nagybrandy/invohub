// lib/billing/entitlements.ts
// Pure plan/limit decisions. Feature flag: BILLING_ENFORCEMENT_ENABLED
// (default OFF) — with it off nothing is ever restricted, exactly as before
// billing existed. Beta grandfathering: BILLING_GRANDFATHER_UNTIL (ISO date);
// accounts created before it are unlimited, and while it is unset everyone is.
//
// TODO(needs-human-review): ÁSZF (legal) and tax sign-off are required before
// BILLING_ENFORCEMENT_ENABLED is turned on in production.
import { PLANS, isPaidPlanId, type Plan, type PlanId, type PlanLimits } from "@/lib/billing/plans";

type Env = Record<string, string | undefined>;

/** Days a paid plan survives a failed payment before the account is downgraded. */
export const PAYMENT_GRACE_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

import { PLAN_LIMIT_REACHED } from "@/lib/billing/plan-codes";
export { PLAN_LIMIT_REACHED };

export type BillingSubscription = {
  plan: PlanId;
  status: string;
  currentPeriodEnd?: Date | null;
  cancelAtPeriodEnd?: boolean;
  /** When the first failed payment of the current dunning round happened. */
  pastDueSince?: Date | null;
  interval?: "monthly" | "yearly" | null;
};

export type BillingAccount = {
  createdAt: Date;
  subscription: BillingSubscription | null;
  /** Issued invoices/proformas/receipts (storno + helyesbítő excluded) this calendar month. */
  documentsThisMonth: number;
};

export type EntitlementOptions = { env?: Env; now?: Date };

export type IssueDecision = { allowed: true } | { allowed: false; code: typeof PLAN_LIMIT_REACHED; status: 402; limit: number };

export type Feature = "api" | "bankMatching";
/** Counted plan limits (how many may exist at once). */
export type Quota = "users" | "billingAccounts" | "webshopShops" | "aiMessages";

const QUOTA_LIMIT: Record<Quota, "users" | "billingAccounts" | "webshopShops" | "aiMessagesPerMonth"> = {
  users: "users",
  billingAccounts: "billingAccounts",
  webshopShops: "webshopShops",
  aiMessages: "aiMessagesPerMonth",
};

/** The plan's count for a quota (null = unlimited). */
export function quotaLimit(plan: Plan, quota: Quota): number | null {
  return plan.limits[QUOTA_LIMIT[quota]];
}

export const billingEnforcementEnabled = (env: Env = process.env): boolean =>
  env.BILLING_ENFORCEMENT_ENABLED?.trim().toLowerCase() === "true";

/** Documents the law forces us to allow whatever the plan. */
const ALWAYS_ALLOWED_TYPES = new Set(["storno", "modify"]);

const UNLIMITED: PlanLimits = {
  documentsPerMonth: null,
  users: null,
  billingAccounts: null,
  aiMessagesPerMonth: null,
  api: true,
  bankMatching: true,
  webshopShops: 99,
};

export function isGrandfathered(account: BillingAccount, env: Env): boolean {
  const raw = env.BILLING_GRANDFATHER_UNTIL?.trim();
  if (!raw) return true; // unset: everyone is unlimited
  const until = new Date(raw);
  if (Number.isNaN(until.getTime())) return true; // unparseable: fail open, never lock a customer out
  return account.createdAt.getTime() < until.getTime();
}

function paidPlanOf(sub: BillingSubscription | null, now: Date): PlanId | null {
  if (!sub || !isPaidPlanId(sub.plan)) return null;
  if (sub.status === "active" || sub.status === "trialing") return sub.plan;
  if (sub.status === "past_due") {
    const since = sub.pastDueSince ?? null;
    if (since && now.getTime() - since.getTime() < PAYMENT_GRACE_DAYS * DAY_MS) return sub.plan;
    return null;
  }
  // canceled / unpaid / incomplete*: a cancel-at-period-end sub stays "active" until Stripe ends it.
  return null;
}

/** The effective plan: the paid one while valid, else free (grandfathered accounts are unlimited). */
export function getPlan(account: BillingAccount, options: EntitlementOptions = {}): Plan {
  const env = options.env ?? process.env;
  const now = options.now ?? new Date();
  const sub = account.subscription;
  let paid = paidPlanOf(sub, now);
  // Cancelled at period end: the paid plan lasts until that date, no longer.
  if (paid && sub?.cancelAtPeriodEnd && sub.currentPeriodEnd && sub.currentPeriodEnd.getTime() <= now.getTime()) paid = null;
  if (paid) return PLANS[paid];
  if (isGrandfathered(account, env)) return { ...PLANS.free, limits: UNLIMITED };
  return PLANS.free;
}

export function canIssueDocument(account: BillingAccount, documentType: string, options: EntitlementOptions = {}): IssueDecision {
  const env = options.env ?? process.env;
  if (!billingEnforcementEnabled(env)) return { allowed: true };
  if (ALWAYS_ALLOWED_TYPES.has(documentType)) return { allowed: true };
  const limit = getPlan(account, options).limits.documentsPerMonth;
  if (limit === null || account.documentsThisMonth < limit) return { allowed: true };
  return { allowed: false, code: PLAN_LIMIT_REACHED, status: 402, limit };
}

export function canUse(account: BillingAccount, feature: Feature, options: EntitlementOptions = {}): boolean {
  if (!billingEnforcementEnabled(options.env ?? process.env)) return true;
  return getPlan(account, options).limits[feature];
}

/** May one more of `quota` be added when `used` already exist? Unlimited (null) and enforcement off always allow. */
export function canAddQuota(account: BillingAccount, quota: Quota, used: number, options: EntitlementOptions = {}): boolean {
  if (!billingEnforcementEnabled(options.env ?? process.env)) return true;
  const limit = quotaLimit(getPlan(account, options), quota);
  return limit === null || used < limit;
}
