// lib/partners/audit.ts
// Audit trail + the limit of record for the partner search (spec 2026-12-05
// §4.5–4.6). Written (and awaited) for every server search and resolve; a
// failed write fails the request, so there is no unaudited cross-account read.
// No IP address or user agent is stored.
import { and, count, eq, gte, lt, min } from "drizzle-orm";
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

/** Inserts the row and returns its id (so a search can add its result counts afterwards). */
export async function recordPartnerAudit(entry: PartnerAuditEntry): Promise<string> {
  const id = createId();
  await db.insert(partnerSearchAudit).values({
    id,
    viewerUserId: entry.viewerUserId,
    action: entry.action,
    query: entry.query ? entry.query.slice(0, MAX_QUERY_CHARS) : null,
    source: entry.source ?? null,
    targetTaxBase: entry.targetTaxBase ?? null,
    resultCounts: entry.resultCounts ? JSON.stringify(entry.resultCounts) : null,
  });
  return id;
}

export async function setPartnerAuditCounts(id: string, resultCounts: Record<string, number>): Promise<void> {
  await db
    .update(partnerSearchAudit)
    .set({ resultCounts: JSON.stringify(resultCounts) })
    .where(eq(partnerSearchAudit.id, id));
}

export type AuditWindowStats = { count: number; oldest: Date | null };

/** Rows of one action since `since`, and the oldest one (for an exact Retry-After). */
export async function partnerAuditWindowStats(
  viewerUserId: string,
  action: PartnerAuditAction,
  since: Date
): Promise<AuditWindowStats> {
  const [row] = await db
    .select({ n: count(), oldest: min(partnerSearchAudit.createdAt) })
    .from(partnerSearchAudit)
    .where(
      and(
        eq(partnerSearchAudit.viewerUserId, viewerUserId),
        eq(partnerSearchAudit.action, action),
        gte(partnerSearchAudit.createdAt, since)
      )
    );
  return { count: Number(row?.n ?? 0), oldest: row?.oldest ? new Date(row.oldest as unknown as string) : null };
}

/** Retention: drop audit rows older than 90 days. Meant for the cron surface. */
export async function purgePartnerAudit(now: Date = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - AUDIT_RETENTION_DAYS * 24 * 60 * 60 * 1000);
  const deleted = await db
    .delete(partnerSearchAudit)
    .where(lt(partnerSearchAudit.createdAt, cutoff))
    .returning({ id: partnerSearchAudit.id });
  return deleted.length;
}
