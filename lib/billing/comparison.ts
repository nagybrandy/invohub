// lib/billing/comparison.ts
// Pure descriptors for the plan comparison table. Components render exactly
// what this returns; coming-soon rows produce no per-plan cells at all.
import { PLANS, PLAN_IDS, type BillingInterval, type Plan, type PlanId } from "@/lib/billing/plans";
import type { FeatureKey, FeatureStatus } from "@/lib/features/status";

export const VAT_RATE = 0.27;
export const grossOf = (net: number): number => Math.round(net * (1 + VAT_RATE));

export type PlanPriceLine = { net: number; gross: number; interval: BillingInterval; monthlyEquivalentYearly: number | null };

export function planPriceLine(plan: PlanId, interval: BillingInterval): PlanPriceLine | null {
  if (plan === "free") return null;
  const net = PLANS[plan].price[interval];
  return {
    net,
    gross: grossOf(net),
    interval,
    monthlyEquivalentYearly: interval === "yearly" ? PLANS[plan].price.monthly * 12 : null,
  };
}

export type Cell =
  | { kind: "count"; value: number | null; unit: "perMonth" | "none" } // null = unlimited
  | { kind: "bool"; value: boolean }
  | { kind: "always" }; // true for every plan
export type ComparisonRow =
  | { key: string; kind: "values"; cells: Cell[] }
  | { key: string; kind: "comingSoon" };

type Statuses = Record<FeatureKey, FeatureStatus>;

export function comparisonRows(plans: Record<PlanId, Plan>, statuses: Statuses): ComparisonRow[] {
  const per = (f: (p: Plan) => Cell): Cell[] => PLAN_IDS.map((id) => f(plans[id]));
  const rows: ComparisonRow[] = [
    { key: "documents", kind: "values", cells: per((p) => ({ kind: "count", value: p.limits.documentsPerMonth, unit: "perMonth" })) },
    { key: "nav", kind: "values", cells: per(() => ({ kind: "always" })) },
    { key: "storno", kind: "values", cells: per(() => ({ kind: "always" })) },
    { key: "currency", kind: "values", cells: per(() => ({ kind: "always" })) },
    { key: "users", kind: "values", cells: per((p) => ({ kind: "count", value: p.limits.users, unit: "none" })) },
    { key: "accounts", kind: "values", cells: per((p) => ({ kind: "count", value: p.limits.billingAccounts, unit: "none" })) },
  ];
  const feature = (key: string, status: FeatureStatus, cells: () => Cell[]) => {
    if (status === "hidden") return;
    rows.push(status === "comingSoon" ? { key, kind: "comingSoon" } : { key, kind: "values", cells: cells() });
  };
  feature("api", statuses.developerApi, () => per((p) => ({ kind: "bool", value: p.limits.api })));
  feature("bankMatching", statuses.bankMatching, () => per((p) => ({ kind: "bool", value: p.limits.bankMatching })));
  // TODO: no AI-message counter exists on this branch, so there is no usage meter; the row shows limits only once "live".
  feature("aiAssistant", statuses.aiAssistant, () => per((p) => ({ kind: "count", value: p.limits.aiMessagesPerMonth, unit: "perMonth" })));
  feature("webshop", statuses.webshop, () => per((p) => ({ kind: "count", value: p.limits.webshopShops, unit: "none" })));
  return rows;
}
