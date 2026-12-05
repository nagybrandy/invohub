// lib/partners/audit.ts
// Audit trail + the limit of record for the partner search (spec 2026-12-05
// §4.5–4.6). Written (and awaited) for every server search and resolve; a
// failed write fails the request, so there is no unaudited cross-account read.
// No IP address or user agent is stored.
import { and, count, eq, gte, lt } from "drizzle-orm";
import { db } from "@/db";
import { partnerSearchAudit } from "@/db/schema";
import { createId } from "@/lib/id";
import { MAX_QUERY_CHARS } from "@/lib/partners/query";

export const AUDIT_RETENTION_DAYS = 90;

export type PartnerAuditAction = "search" | "resolve" | "rate_limited";

export type PartnerAuditEntry = {
  viewerUserId: string;
  action: PartnerAuditAction;
  /** Normalized query; truncated here. Omit for resolve. */
  query?: string;
  source?: string;
  /** The public 8-digit törzsszám, never an account id. */
  targetTaxBase?: string;
  resultCounts?: Record<string, number>;
};

export async function recordPartnerAudit(entry: PartnerAuditEntry): Promise<void> {
  await db.insert(partnerSearchAudit).values({
    id: createId(),
    viewerUserId: entry.viewerUserId,
    action: entry.action,
    query: entry.query ? entry.query.slice(0, MAX_QUERY_CHARS) : null,
    source: entry.source ?? null,
    targetTaxBase: entry.targetTaxBase ?? null,
    resultCounts: entry.resultCounts ? JSON.stringify(entry.resultCounts) : null,
  });
}

export async function countPartnerAudit(viewerUserId: string, action: PartnerAuditAction, since: Date): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(partnerSearchAudit)
    .where(
      and(
        eq(partnerSearchAudit.viewerUserId, viewerUserId),
        eq(partnerSearchAudit.action, action),
        gte(partnerSearchAudit.createdAt, since)
      )
    );
  return Number(row?.n ?? 0);
}

/** Retention: drop audit rows older than 90 days. Meant for the cron surface. */
export async function purgePartnerAudit(now: Date = new Date()): Promise<void> {
  const cutoff = new Date(now.getTime() - AUDIT_RETENTION_DAYS * 24 * 60 * 60 * 1000);
  await db.delete(partnerSearchAudit).where(lt(partnerSearchAudit.createdAt, cutoff));
}
