// lib/partners/rate-limit.ts
// Per-ACCOUNT limits for the partner search and resolve endpoints (spec
// 2026-12-05 §4.5). The in-memory limiter is only the cheap first gate (it is
// per serverless instance); the limit of record is the audit table, which every
// instance shares.
//
// Insert-then-count: reading the count and THEN writing the row lets a
// concurrent burst all pass. So an allowed request first inserts its own
// attempt row (which doubles as its audit row), then counts including it and
// is rejected when over. Requests that are already over the limit write no row
// (at most one "rate_limited" row per user per minute), so abuse cannot grow
// the table without bound.
import { checkRateLimitShared } from "@/lib/api/rate-limit-shared";
import {
  partnerAuditWindowStats,
  recordPartnerAudit,
  type AuditWindowStats,
  type PartnerAuditAction,
  type PartnerAuditEntry,
} from "@/lib/partners/audit";

export type PartnerLimitKind = "search" | "resolve";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

export const PARTNER_LIMITS: Record<PartnerLimitKind, { limit: number; windowMs: number }[]> = {
  search: [
    { limit: 30, windowMs: MINUTE },
    { limit: 600, windowMs: DAY },
  ],
  resolve: [
    { limit: 20, windowMs: 10 * MINUTE },
    { limit: 100, windowMs: DAY },
  ],
};

export type PartnerRateLimitResult =
  | { allowed: true; auditId: string }
  | { allowed: false; retryAfterSeconds: number };

type Deps = {
  /** Fields of the attempt/audit row besides viewer + action (query; or source + targetTaxBase). */
  entry: Omit<PartnerAuditEntry, "viewerUserId" | "action">;
  stats?: (userId: string, action: PartnerAuditAction, since: Date) => Promise<AuditWindowStats>;
  record?: (entry: PartnerAuditEntry) => Promise<string>;
  now?: Date;
};

export async function checkPartnerRateLimit(
  userId: string,
  kind: PartnerLimitKind,
  deps: Deps
): Promise<PartnerRateLimitResult> {
  const stats = deps.stats ?? partnerAuditWindowStats;
  const record = deps.record ?? recordPartnerAudit;
  const now = deps.now ?? new Date();
  const limits = PARTNER_LIMITS[kind];

  const blockedFor = (windowMs: number, oldest: Date | null) => {
    const until = (oldest ?? now).getTime() + windowMs;
    return { allowed: false as const, retryAfterSeconds: Math.max(1, Math.ceil((until - now.getTime()) / 1000)) };
  };

  const memory = await checkRateLimitShared(`partners:${kind}:${userId}`, limits[0].limit, limits[0].windowMs);
  if (!memory.allowed) return { allowed: false, retryAfterSeconds: Math.max(1, memory.retryAfterSeconds) };

  async function noteRateLimited() {
    const recent = await stats(userId, "rate_limited", new Date(now.getTime() - MINUTE));
    if (recent.count === 0) await record({ viewerUserId: userId, action: "rate_limited", ...deps.entry });
  }

  // Pre-check: already over → no attempt row.
  for (const { limit, windowMs } of limits) {
    const seen = await stats(userId, kind, new Date(now.getTime() - windowMs));
    if (seen.count >= limit) {
      await noteRateLimited();
      return blockedFor(windowMs, seen.oldest);
    }
  }

  const auditId = await record({ viewerUserId: userId, action: kind, ...deps.entry });

  // Count including our own row: a burst that all passed the pre-check is caught here.
  for (const { limit, windowMs } of limits) {
    const seen = await stats(userId, kind, new Date(now.getTime() - windowMs));
    if (seen.count > limit) return blockedFor(windowMs, seen.oldest);
  }
  return { allowed: true, auditId };
}
