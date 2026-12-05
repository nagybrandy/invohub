// lib/billing/store.ts
// Drizzle access for billing. Tests mock this module (and @/db), never a real DB.
import { and, count, eq, gte, lt, ne, notInArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { invoice, receipt, stripeEvent, subscription, subscriptionInvoiceJob, user } from "@/db/schema";
import type { BillingAccount, BillingSubscription } from "@/lib/billing/entitlements";
import { createId } from "@/lib/id";
import { isPlanId } from "@/lib/billing/plans";

export type SubscriptionRow = typeof subscription.$inferSelect;
export type SubscriptionPatch = Partial<Omit<SubscriptionRow, "id" | "userId" | "createdAt" | "updatedAt">>;

export async function getSubscriptionByUser(userId: string): Promise<SubscriptionRow | null> {
  const [row] = await db.select().from(subscription).where(eq(subscription.userId, userId));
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

/** True when this call is the first to see the event; false = duplicate (no-op). */
export async function claimStripeEvent(id: string, type: string): Promise<boolean> {
  const rows = await db.insert(stripeEvent).values({ id, type, processedAt: new Date() }).onConflictDoNothing().returning({ id: stripeEvent.id });
  return rows.length > 0;
}

/** Give the claim back after a handler failure so Stripe's retry is processed. */
export async function releaseStripeEvent(id: string): Promise<void> {
  await db.delete(stripeEvent).where(eq(stripeEvent.id, id));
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
  };
}

/** Issued invoices (not storno/helyesbítő, not drafts) + receipts of this calendar month. */
export async function countDocumentsThisMonth(userId: string, now: Date = new Date()): Promise<number> {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const [inv] = await db
    .select({ n: count() })
    .from(invoice)
    .where(
      and(
        eq(invoice.userId, userId),
        ne(invoice.status, "draft"),
        sql`${invoice.invoiceNumber} <> ''`,
        notInArray(invoice.documentType, ["storno", "modify"]),
        gte(invoice.issueDate, iso(start)),
        lt(invoice.issueDate, iso(end))
      )
    );
  const [rec] = await db
    .select({ n: count() })
    .from(receipt)
    .where(and(eq(receipt.userId, userId), gte(receipt.issuedAt, start), lt(receipt.issuedAt, end)));
  return Number(inv?.n ?? 0) + Number(rec?.n ?? 0);
}

export async function getBillingAccount(userId: string, now: Date = new Date()): Promise<BillingAccount | null> {
  const [u] = await db.select({ createdAt: user.createdAt }).from(user).where(eq(user.id, userId));
  if (!u) return null;
  const [sub, documentsThisMonth] = await Promise.all([getSubscriptionByUser(userId), countDocumentsThisMonth(userId, now)]);
  return { createdAt: u.createdAt, subscription: toBillingSubscription(sub), documentsThisMonth };
}
