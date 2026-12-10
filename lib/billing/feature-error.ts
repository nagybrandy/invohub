// lib/billing/feature-error.ts
// Client side of the 402 planFeatureNotIncluded answer (lib/billing/errors.ts):
// which translated message to show instead of the raw English API text.
import { ApiError } from "@/lib/api/client";
import { PLAN_FEATURE_NOT_INCLUDED } from "@/lib/billing/plan-codes";

const FEATURES = new Set(["api", "bankMatching"]);

export function planFeatureErrorKey(e: unknown): string | null {
  if (!(e instanceof ApiError) || e.status !== 402 || e.code !== PLAN_FEATURE_NOT_INCLUDED) return null;
  const feature = (e.body as { feature?: unknown } | undefined)?.feature;
  return typeof feature === "string" && FEATURES.has(feature) ? `subscription.featureNotIncluded.${feature}` : null;
}
