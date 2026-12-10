// lib/billing/view.ts
// Pure: turns the stored account + env into the one payload the subscription
// screen renders, so the client never re-derives entitlement rules.
// No Stripe key or price id is ever returned, only booleans.
import {
  PAYMENT_GRACE_DAYS,
  billingEnforcementEnabled,
  getPlan,
  isGrandfathered,
  type BillingAccount,
} from "@/lib/billing/entitlements";
import { budapestMonthRange } from "@/lib/billing/month";
import {
  BILLING_INTERVALS,
  getStripePriceId,
  isPaidPlanId,
  type BillingInterval,
  type PaidPlanId,
  type PlanId,
} from "@/lib/billing/plans";
import { isWebhookConfigured } from "@/lib/billing/stripe-client";

type Env = Record<string, string | undefined>;
const DAY_MS = 24 * 60 * 60 * 1000;

export type BillingViewState = "free" | "active" | "canceling" | "pastDueGrace" | "pastDueExpired" | "grandfathered";

export type BillingStatus = {
  configured: boolean;
  purchasable: Record<PaidPlanId, Record<BillingInterval, boolean>>;
  enforcement: boolean;
  canManage: boolean;
  hasCustomer: boolean;
  state: BillingViewState;
  plan: PlanId;
  subscribedPlan: PlanId | null;
  interval: BillingInterval | null;
  currentPeriodEnd: string | null;
  graceEndsAt: string | null;
  grandfatherEndsAt: string | null;
  usage: {
    documents: { used: number; limit: number | null };
    // TODO: users / billingAccounts counts and the AI-message counter do not exist on this branch.
    users?: { used: number; limit: number | null };
    billingAccounts?: { used: number; limit: number | null };
    aiMessages?: { used: number; limit: number | null };
  };
  periodResetsAt: string;
  limitReached: boolean;
};

export type DeriveOptions = {
  env?: Env;
  now?: Date;
  canManage: boolean;
  hasCustomer: boolean;
  /** Typed AI messages this month (lib/assistant/store countAiMessagesThisMonth); omitted when not counted. */
  aiMessagesUsed?: number;
};

export function deriveBillingView(account: BillingAccount, options: DeriveOptions): BillingStatus {
  const env = options.env ?? process.env;
  const now = options.now ?? new Date();
  const sub = account.subscription;
  const plan = getPlan(account, { env, now });
  const enforcement = billingEnforcementEnabled(env);
  const subscribedPaid = sub && isPaidPlanId(sub.plan);

  let state: BillingViewState;
  if (plan.id !== "free") {
    state = sub?.status === "past_due" ? "pastDueGrace" : sub?.cancelAtPeriodEnd ? "canceling" : "active";
  } else if (subscribedPaid && (sub.status === "past_due" || sub.status === "unpaid")) {
    state = "pastDueExpired";
  } else if (isGrandfathered(account, env)) {
    state = "grandfathered";
  } else {
    state = "free";
  }

  // Without the webhook secret a payment would never activate the plan, so a
  // half-configured Stripe (key but no webhook secret) counts as not configured.
  const configured = isWebhookConfigured(env);
  const purchasable = {} as BillingStatus["purchasable"];
  for (const p of ["alap", "pro", "uzlet"] as const) {
    purchasable[p] = {} as Record<BillingInterval, boolean>;
    for (const i of BILLING_INTERVALS) purchasable[p][i] = configured && getStripePriceId(p, i, env) !== null;
  }

  const limit = plan.limits.documentsPerMonth;
  const used = account.documentsThisMonth;
  const showsSub = state === "active" || state === "canceling" || state === "pastDueGrace";
  const graceEndsAt =
    sub?.status === "past_due" && sub.pastDueSince ? new Date(sub.pastDueSince.getTime() + PAYMENT_GRACE_DAYS * DAY_MS).toISOString() : null;

  return {
    configured,
    purchasable,
    enforcement,
    canManage: options.canManage,
    hasCustomer: options.hasCustomer,
    state,
    plan: plan.id,
    subscribedPlan: subscribedPaid ? sub.plan : null,
    interval: showsSub ? (sub?.interval ?? null) : null,
    currentPeriodEnd: sub?.currentPeriodEnd ? sub.currentPeriodEnd.toISOString() : null,
    graceEndsAt: state === "pastDueGrace" ? graceEndsAt : null,
    grandfatherEndsAt: null, // TODO(owner question 3): no end date exists in the backend yet.
    usage: {
      documents: { used, limit },
      ...(options.aiMessagesUsed === undefined ? {} : { aiMessages: { used: options.aiMessagesUsed, limit: plan.limits.aiMessagesPerMonth } }),
    },
    periodResetsAt: budapestMonthRange(now).end.toISOString(),
    limitReached: enforcement && limit !== null && used >= limit,
  };
}
