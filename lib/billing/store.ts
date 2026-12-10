// lib/billing/store.ts
// Drizzle access for billing. Tests mock this module (and @/db), never a real DB.
import { and, count, eq, gte, inArray, isNull, lt, ne, or, sql } from "drizzle-orm";
import { budapestMonthRange } from "@/lib/billing/month";
import { db } from "@/db";
import { invoice, receipt, stripeEvent, subscription, subscriptionInvoiceJob, user } from "@/db/schema";
import type { BillingAccount, BillingSubscription } from "@/lib/billing/entitlements";
import { createId } from "@/lib/id";
import { isPlanId } from "@/lib/billing/plans";

export type SubscriptionRow = typeof subscription.$inferSelect;
export type SubscriptionPatch = Partial<Omit<SubscriptionRow, "id" | "userId" | "createdAt" | "updatedAt">>;

export async function getSubscriptionByUser(userId: string, executor: Pick<typeof db, "select"> = db): Promise<SubscriptionRow | null> {
  const [row] = await executor.select().from(subscription).where(eq(subscription.userId, userId));
  return row ?? null;
}

export async function getSubscriptionByCustomer(customerId: string): Promise<SubscriptionRow | null> {
  const [row] = await db.select().from(subscription).where(eq(subscription.stripeCustomerId, customerId));
  return row ?? null;
}

/** Insert or update the account's subscription row (one per account). */
export async function saveSubscription(userId: string, customerId: string, patch: SubscriptionPatch): Promise<void> {
  const now = new Date();
  await db
    .insert(subscription)
    .values({ id: createId(), userId, stripeCustomerId: customerId, createdAt: now, updatedAt: now, ...patch })
    .onConflictDoUpdate({
      target: subscription.userId,
      set: { stripeCustomerId: customerId, ...patch, updatedAt: now },
    });
}

/** A claimed-but-never-completed event can be taken over after this long (lost event recovery). */
export const STALE_CLAIM_MS = 5 * 60 * 1000;

/**
 * True when this call owns the event: first sight, or a previous claim that
 * never completed and is older than STALE_CLAIM_MS (the handler crashed).
 * False = already processed or being processed right now (duplicate, no-op).
 */
export async function claimStripeEvent(id: string, type: string, now: Date = new Date()): Promise<boolean> {
  const inserted = await db.insert(stripeEvent).values({ id, type, processedAt: now }).onConflictDoNothing().returning({ id: stripeEvent.id });
  if (inserted.length > 0) return true;
  const reclaimed = await db
    .update(stripeEvent)
    .set({ processedAt: now })
    .where(and(eq(stripeEvent.id, id), isNull(stripeEvent.completedAt), lt(stripeEvent.processedAt, new Date(now.getTime() - STALE_CLAIM_MS))))
    .returning({ id: stripeEvent.id });
  return reclaimed.length > 0;
}

export async function completeStripeEvent(id: string): Promise<void> {
  await db.update(stripeEvent).set({ completedAt: new Date() }).where(eq(stripeEvent.id, id));
}

/** Give the claim back after a handler failure so Stripe's retry is processed at once. */
export async function releaseStripeEvent(id: string): Promise<void> {
  await db.delete(stripeEvent).where(and(eq(stripeEvent.id, id), isNull(stripeEvent.completedAt)));
}

/** Records a pending subscription-fee invoice job (idempotent per Stripe invoice). Issues nothing. */
export async function recordSubscriptionInvoiceJob(job: { userId: string; stripeInvoiceId: string; amountPaid: number; currency: string }): Promise<void> {
  await db
    .insert(subscriptionInvoiceJob)
    .values({ id: createId(), ...job, status: "pending", createdAt: new Date() })
    .onConflictDoNothing();
}

export type SubscriptionInvoiceJobRow = typeof subscriptionInvoiceJob.$inferSelect;

/** A "processing" job whose owner vanished (crash, timeout) can be taken over after this long. */
export const SUBSCRIPTION_INVOICE_STALE_MS = 5 * 60 * 1000;
/** Failed jobs are retried by the cron until this many attempts. */
export const SUBSCRIPTION_INVOICE_MAX_ATTEMPTS = 10;

export async function getSubscriptionInvoiceJob(stripeInvoiceId: string): Promise<SubscriptionInvoiceJobRow | null> {
  const [row] = await db.select().from(subscriptionInvoiceJob).where(eq(subscriptionInvoiceJob.stripeInvoiceId, stripeInvoiceId));
  return row ?? null;
}

/**
 * Takes ownership of a job (compare-and-set): pending or failed, or a stale
 * processing claim. Returns the claimed row (its updatedAt is the ownership
 * token for later writes), or null when someone else owns it or it is done.
 */
export async function claimSubscriptionInvoiceJob(id: string, now: Date = new Date()): Promise<SubscriptionInvoiceJobRow | null> {
  const staleBefore = new Date(now.getTime() - SUBSCRIPTION_INVOICE_STALE_MS);
  const [row] = await db
    .update(subscriptionInvoiceJob)
    .set({ status: "processing", updatedAt: now, attempts: sql`${subscriptionInvoiceJob.attempts} + 1` })
    .where(
      and(
        eq(subscriptionInvoiceJob.id, id),
        or(
          inArray(subscriptionInvoiceJob.status, ["pending", "failed"]),
          and(eq(subscriptionInvoiceJob.status, "processing"), or(isNull(subscriptionInvoiceJob.updatedAt), lt(subscriptionInvoiceJob.updatedAt, staleBefore)))
        )
      )
    )
    .returning();
  return row ?? null;
}

export type SubscriptionInvoiceJobPatch = Partial<Pick<SubscriptionInvoiceJobRow, "status" | "invoiceId" | "issuerUserId" | "lastError" | "issuedAt">>;

/** Writes onto a job only while this caller still owns the claim (status processing + same updatedAt). */
export async function updateClaimedSubscriptionInvoiceJob(job: SubscriptionInvoiceJobRow, patch: SubscriptionInvoiceJobPatch): Promise<boolean> {
  if (!job.updatedAt) return false;
  const rows = await db
    .update(subscriptionInvoiceJob)
    .set(patch)
    .where(and(eq(subscriptionInvoiceJob.id, job.id), eq(subscriptionInvoiceJob.status, "processing"), eq(subscriptionInvoiceJob.updatedAt, job.updatedAt)))
    .returning({ id: subscriptionInvoiceJob.id });
  return rows.length > 0;
}

/** Jobs the cron should (re)try: pending, failed below the attempt cap, or stale processing. Oldest first. */
export async function listRetryableSubscriptionInvoiceJobs(now: Date = new Date(), limit = 50): Promise<SubscriptionInvoiceJobRow[]> {
  const staleBefore = new Date(now.getTime() - SUBSCRIPTION_INVOICE_STALE_MS);
  return db
    .select()
    .from(subscriptionInvoiceJob)
    .where(
      or(
        eq(subscriptionInvoiceJob.status, "pending"),
        and(eq(subscriptionInvoiceJob.status, "failed"), lt(subscriptionInvoiceJob.attempts, SUBSCRIPTION_INVOICE_MAX_ATTEMPTS)),
        and(eq(subscriptionInvoiceJob.status, "processing"), or(isNull(subscriptionInvoiceJob.updatedAt), lt(subscriptionInvoiceJob.updatedAt, staleBefore)))
      )
    )
    .orderBy(subscriptionInvoiceJob.createdAt)
    .limit(limit);
}

export async function getUserEmail(userId: string): Promise<string | null> {
  const [row] = await db.select({ email: user.email }).from(user).where(eq(user.id, userId));
  return row?.email ?? null;
}

export function toBillingSubscription(row: SubscriptionRow | null): BillingSubscription | null {
  if (!row || !isPlanId(row.plan)) return null;
  return {
    plan: row.plan,
    status: row.status,
    currentPeriodEnd: row.currentPeriodEnd,
    cancelAtPeriodEnd: row.cancelAtPeriodEnd,
    pastDueSince: row.pastDueSince,
    interval: row.interval === "monthly" || row.interval === "yearly" ? row.interval : null,
  };
}

type Executor = Pick<typeof db, "select">;

/**
 * Documents issued this Budapest calendar month, by the SERVER timestamp
 * (invoice.issued_at, falling back to created_at for rows from before it
 * existed), never the client-chosen issue date. Storno/helyesbitő that
 * reference an original are exempt and not counted; one without a reference
 * is counted like any other document.
 */
export async function countDocumentsThisMonth(userId: string, now: Date = new Date(), executor: Executor = db): Promise<number> {
  const { start, end } = budapestMonthRange(now);
  const issuedAt = sql`coalesce(${invoice.issuedAt}, ${invoice.createdAt})`;
  const [inv] = await executor
    .select({ n: count() })
    .from(invoice)
    .where(
      and(
        eq(invoice.userId, userId),
        ne(invoice.status, "draft"),
        sql`${invoice.invoiceNumber} <> ''`,
        sql`not (${invoice.documentType} in ('storno', 'modify') and (${invoice.originalInvoiceId} is not null or ${invoice.modifiesInvoiceId} is not null))`,
        sql`${issuedAt} >= ${start}`,
        sql`${issuedAt} < ${end}`
      )
    );
  const [rec] = await executor
    .select({ n: count() })
    .from(receipt)
    .where(and(eq(receipt.userId, userId), gte(receipt.issuedAt, start), lt(receipt.issuedAt, end)));
  return Number(inv?.n ?? 0) + Number(rec?.n ?? 0);
}

/** An ISSUED (non-draft, numbered) invoice or receipt of this account: a valid storno/helyesbitő target. */
export async function referencedDocumentIssued(userId: string, documentId: string, executor: Executor = db): Promise<boolean> {
  const [inv] = await executor
    .select({ id: invoice.id })
    .from(invoice)
    .where(and(eq(invoice.id, documentId), eq(invoice.userId, userId), ne(invoice.status, "draft"), sql`${invoice.invoiceNumber} <> ''`));
  if (inv) return true;
  const [rec] = await executor.select({ id: receipt.id }).from(receipt).where(and(eq(receipt.id, documentId), eq(receipt.userId, userId)));
  return Boolean(rec);
}

/**
 * Account + usage for entitlement checks. Pass `tx` when called inside the
 * issuing transaction: the account row is then locked (FOR NO KEY UPDATE,
 * so unrelated FK inserts still proceed) before counting, which serialises
 * concurrent issues of the same account and stops them overshooting the limit.
 */
export async function getBillingAccount(userId: string, now: Date = new Date(), tx?: Executor): Promise<BillingAccount | null> {
  const executor: Executor = tx ?? db;
  const userQuery = executor.select({ createdAt: user.createdAt }).from(user).where(eq(user.id, userId));
  const [u] = await (tx ? userQuery.for("no key update") : userQuery);
  if (!u) return null;
  const [sub, documentsThisMonth] = await Promise.all([getSubscriptionByUser(userId, executor), countDocumentsThisMonth(userId, now, executor)]);
  return { createdAt: u.createdAt, subscription: toBillingSubscription(sub), documentsThisMonth };
}
