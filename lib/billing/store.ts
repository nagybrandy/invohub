// lib/billing/store.ts
// Drizzle access for billing. Tests mock this module (and @/db), never a real DB.
import { and, count, eq, gte, isNull, lt, ne, sql } from "drizzle-orm";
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
