// lib/billing/errors.ts
// Dependency-free billing errors, so API routes can import them without
// pulling @/db in transitively (same pattern as lib/invoices/errors.ts).
import { PLAN_FEATURE_NOT_INCLUDED, PLAN_LIMIT_REACHED, PLAN_QUOTA_REACHED } from "@/lib/billing/plan-codes";

/** 402: a new document would exceed the plan's monthly limit. Storno/helyesbítő never raise this. */
export class PlanLimitReachedError extends Error {
  readonly code = PLAN_LIMIT_REACHED;
  readonly status = 402 as const;
  readonly limit: number;
  constructor(limit: number) {
    super(`Monthly document limit (${limit}) of the current plan reached.`);
    this.name = "PlanLimitReachedError";
    this.limit = limit;
  }
}

/** JSON body + status for routes translating the error. */
export function planLimitResponse(error: PlanLimitReachedError): Response {
  return Response.json({ error: error.message, code: error.code, limit: error.limit }, { status: 402 });
}

/** Plan features that are on/off per plan (lib/billing/plans.ts limits). */
export type PlanFeature = "api" | "bankMatching";

/** 402: the account's current plan does not include this feature. Only raised while enforcement is on. */
export class PlanFeatureNotIncludedError extends Error {
  readonly code = PLAN_FEATURE_NOT_INCLUDED;
  readonly status = 402 as const;
  readonly feature: PlanFeature;
  constructor(feature: PlanFeature) {
    super(`The current plan does not include this feature (${feature}).`);
    this.name = "PlanFeatureNotIncludedError";
    this.feature = feature;
  }
}

export function planFeatureResponse(error: PlanFeatureNotIncludedError): Response {
  return Response.json({ error: error.message, code: error.code, feature: error.feature }, { status: 402 });
}

/** Counted plan limits (users, billing accounts, webshops). */
export type PlanQuota = "users" | "billingAccounts" | "webshopShops" | "aiMessages";

/** 402: adding one more would exceed the plan's count. Only raised while enforcement is on. */
export class PlanQuotaReachedError extends Error {
  readonly code = PLAN_QUOTA_REACHED;
  readonly status = 402 as const;
  readonly quota: PlanQuota;
  readonly limit: number;
  constructor(quota: PlanQuota, limit: number) {
    super(`The current plan allows at most ${limit} (${quota}).`);
    this.name = "PlanQuotaReachedError";
    this.quota = quota;
    this.limit = limit;
  }
}

export function planQuotaResponse(error: PlanQuotaReachedError): Response {
  return Response.json({ error: error.message, code: error.code, quota: error.quota, limit: error.limit }, { status: 402 });
}
