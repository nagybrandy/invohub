// lib/billing/feature-error.ts
// Client side of the 402 planFeatureNotIncluded answer (lib/billing/errors.ts):
// which translated message to show instead of the raw English API text.
import { ApiError } from "@/lib/api/client";
import { PLAN_FEATURE_NOT_INCLUDED, PLAN_QUOTA_REACHED } from "@/lib/billing/plan-codes";

const FEATURES = new Set(["api", "bankMatching"]);

export function planFeatureErrorKey(e: unknown): string | null {
  if (!(e instanceof ApiError) || e.status !== 402 || e.code !== PLAN_FEATURE_NOT_INCLUDED) return null;
  const feature = (e.body as { feature?: unknown } | undefined)?.feature;
  return typeof feature === "string" && FEATURES.has(feature) ? `subscription.featureNotIncluded.${feature}` : null;
}

const QUOTAS = new Set(["users", "billingAccounts", "webshopShops"]);

/** The 402 planQuotaReached answer: i18n key (takes {{limit}}) and the plan's count. */
export function planQuotaError(e: unknown): { key: string; limit: number } | null {
  if (!(e instanceof ApiError) || e.status !== 402 || e.code !== PLAN_QUOTA_REACHED) return null;
  const body = e.body as { quota?: unknown; limit?: unknown } | undefined;
  if (typeof body?.quota !== "string" || !QUOTAS.has(body.quota)) return null;
  return { key: `subscription.quotaReached.${body.quota}`, limit: typeof body.limit === "number" ? body.limit : 0 };
}
