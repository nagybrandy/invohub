// lib/billing/composer-limit.ts
// What the invoice composer shows about the monthly plan limit (spec E1-E3).
// Storno and helyesbítő are never blocked: the server exempts them and so does
// this, whatever the usage.
import { ApiError } from "@/lib/api/client";
import { PLAN_LIMIT_REACHED } from "@/lib/billing/plan-codes";
import type { BillingStatus } from "@/lib/billing/view";

const EXEMPT_TYPES = new Set(["storno", "modify"]);

export type ComposerLimit = {
  chip: { used: number; limit: number; tone: "amber" | "red" } | null;
  /** Issuing (not draft saving) is unavailable. */
  blocked: boolean;
  /** Owner/admin: may show the upgrade button. */
  canUpgrade: boolean;
  limit: number | null;
  resetsAt: string | null;
};

const NONE: ComposerLimit = { chip: null, blocked: false, canUpgrade: false, limit: null, resetsAt: null };

export function composerLimit(status: BillingStatus | null, documentType: string): ComposerLimit {
  if (!status || !status.enforcement) return NONE;
  const { used, limit } = status.usage.documents;
  if (limit === null) return NONE;
  if (EXEMPT_TYPES.has(documentType)) return { ...NONE, limit, resetsAt: status.periodResetsAt };
  const chip = used >= limit ? { used, limit, tone: "red" as const } : used / limit >= 0.8 ? { used, limit, tone: "amber" as const } : null;
  return { chip, blocked: used >= limit, canUpgrade: status.canManage, limit, resetsAt: status.periodResetsAt };
}

/** The 402 planLimitReached answer of an issue route (`limit` is in the body). */
export function isPlanLimitError(e: unknown): { limit: number | null } | null {
  if (!(e instanceof ApiError) || e.status !== 402 || e.code !== PLAN_LIMIT_REACHED) return null;
  const limit = (e.body as { limit?: unknown } | undefined)?.limit;
  return { limit: typeof limit === "number" ? limit : null };
}
