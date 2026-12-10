// lib/billing/banner.ts
// Which single banner the subscription page shows (spec §3.3 precedence).
// Pure; the component maps `id` to subscription.banner.<id>.{title,body}.
import type { PlanId } from "@/lib/billing/plans";
import type { BillingStatus } from "@/lib/billing/view";

export type BannerId =
  | "loadError"
  | "checkoutError"
  | "processing"
  | "success"
  | "cancelled"
  | "pastDue"
  | "pastDueExpired"
  | "canceling"
  | "limit"
  | "native"
  | "readOnly"
  | "notConfigured"
  | "notEnforced";

export type Banner = {
  id: BannerId;
  tone: "info" | "ok" | "warn" | "err" | "neutral";
  role: "alert" | "status";
  retry?: boolean;
  plan?: PlanId;
  date?: string;
  limit?: number;
};

export type BannerContext = {
  loadError: boolean;
  checkoutError: boolean;
  returnFlag: "success" | "cancelled" | "portal" | null;
  /** Returned from Checkout but the webhook has not made the plan paid yet. */
  processing: boolean;
  native: boolean;
};

export function pickBanner(status: BillingStatus | null, ctx: BannerContext): Banner | null {
  if (ctx.loadError) return { id: "loadError", tone: "err", role: "alert", retry: true };
  if (ctx.checkoutError) return { id: "checkoutError", tone: "err", role: "alert", retry: true };
  if (ctx.returnFlag === "success") {
    if (ctx.processing || !status) return { id: "processing", tone: "info", role: "status" };
    return { id: "success", tone: "ok", role: "status", plan: status.plan };
  }
  if (ctx.returnFlag === "cancelled") return { id: "cancelled", tone: "neutral", role: "status" };
  if (!status) return null;

  const plan = status.subscribedPlan ?? undefined;
  if (status.state === "pastDueGrace") return { id: "pastDue", tone: "warn", role: "alert", plan, date: status.graceEndsAt ?? undefined };
  if (status.state === "pastDueExpired") return { id: "pastDueExpired", tone: "err", role: "alert", plan };
  if (status.state === "canceling") return { id: "canceling", tone: "info", role: "status", plan, date: status.currentPeriodEnd ?? undefined };
  if (status.limitReached) {
    return { id: "limit", tone: "warn", role: "alert", limit: status.usage.documents.limit ?? undefined, date: status.periodResetsAt };
  }
  if (ctx.native) return { id: "native", tone: "neutral", role: "status" };
  if (!status.canManage) return { id: "readOnly", tone: "neutral", role: "status" };
  if (!status.configured) return { id: "notConfigured", tone: "neutral", role: "status" };
  if (!status.enforcement && status.state === "free") return { id: "notEnforced", tone: "neutral", role: "status" };
  return null;
}
