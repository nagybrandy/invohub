// lib/billing/cta.ts
// Which button (if any) a plan column or the current-plan card shows.
// Purely derived from the status payload, so unconfigured Stripe can never
// produce a button that would hit a 503.
import type { BillingInterval, PlanId } from "@/lib/billing/plans";
import type { BillingStatus } from "@/lib/billing/view";

export type Cta = "none" | "current" | "choose" | "portal" | "soon";

const SUBSCRIBED_STATES = new Set(["active", "canceling", "pastDueGrace", "pastDueExpired"]);

export function ctaFor(status: BillingStatus | null, plan: PlanId, interval: BillingInterval, native: boolean): Cta {
  if (!status || native || !status.canManage) return "none";
  const subscribed = SUBSCRIBED_STATES.has(status.state);
  if (subscribed) {
    if (status.state === "active" && status.plan === plan) return "current";
    return status.hasCustomer && status.configured ? "portal" : "none";
  }
  if (plan === "free") return "current";
  return status.purchasable[plan][interval] ? "choose" : "soon";
}

export type CurrentPlanAction = "none" | "compare" | "viewPlans" | "manage" | "resume" | "updatePayment";

export function currentPlanAction(status: BillingStatus): CurrentPlanAction {
  if (!status.canManage) return "none";
  // Portal actions need Stripe; without keys they would only ever answer 503.
  const portal = status.hasCustomer && status.configured;
  switch (status.state) {
    case "free":
      return "compare";
    case "grandfathered":
      return "viewPlans";
    case "active":
      return portal ? "manage" : "none";
    case "canceling":
      return portal ? "resume" : "none";
    case "pastDueGrace":
    case "pastDueExpired":
      return portal ? "updatePayment" : "none";
  }
}
