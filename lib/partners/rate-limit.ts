// lib/partners/rate-limit.ts
// Per-ACCOUNT limits for the partner search and resolve endpoints (spec
// 2026-12-05 §4.5). The in-memory limiter is only the cheap first gate (it is
// per serverless instance); the limit of record is a count on the audit table,
// which every instance shares.
import { checkRateLimit } from "@/lib/api/rate-limit";
import { countPartnerAudit, type PartnerAuditAction } from "@/lib/partners/audit";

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

export type PartnerRateLimitResult = { allowed: true } | { allowed: false; retryAfterSeconds: number };

export async function checkPartnerRateLimit(
  userId: string,
  kind: PartnerLimitKind,
  deps: {
    countAudit?: (userId: string, action: PartnerAuditAction, since: Date) => Promise<number>;
    now?: Date;
  } = {}
): Promise<PartnerRateLimitResult> {
  const countAudit = deps.countAudit ?? countPartnerAudit;
  const now = deps.now ?? new Date();
  const [short] = PARTNER_LIMITS[kind];

  const memory = checkRateLimit(`partners:${kind}:${userId}`, short.limit, short.windowMs);
  if (!memory.allowed) return { allowed: false, retryAfterSeconds: Math.max(1, memory.retryAfterSeconds) };

  for (const { limit, windowMs } of PARTNER_LIMITS[kind]) {
    // The current request is not in the audit table yet, so `>= limit` means this one would be number limit+1.
    const used = await countAudit(userId, kind, new Date(now.getTime() - windowMs));
    if (used >= limit) return { allowed: false, retryAfterSeconds: Math.ceil(windowMs / 1000) };
  }
  return { allowed: true };
}
