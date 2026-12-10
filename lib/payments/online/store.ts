// lib/payments/online/store.ts
// Drizzle access for online invoice payment. Tests mock this module (and
// @/db); nothing here is exercised against a live database in tests.
import { and, desc, eq, gte, isNull, ne } from "drizzle-orm";
import { db } from "@/db";
import { invoice, onlinePayment, onlinePaymentAccount } from "@/db/schema";
import { runInTransaction } from "@/db/transaction";
import { lockInvoicesForUpdate, markInvoicePaidLocked } from "@/lib/invoices/service";
import { createId } from "@/lib/id";

export type OnlineProvider = "stripe" | "barion";
export type OnlinePaymentAccountRow = typeof onlinePaymentAccount.$inferSelect;
export type OnlinePaymentRow = typeof onlinePayment.$inferSelect;

export async function getPaymentAccount(userId: string, provider: OnlineProvider): Promise<OnlinePaymentAccountRow | null> {
  const [row] = await db
    .select()
    .from(onlinePaymentAccount)
    .where(and(eq(onlinePaymentAccount.userId, userId), eq(onlinePaymentAccount.provider, provider)));
  return row ?? null;
}

export async function getPaymentAccountByExternalId(provider: OnlineProvider, externalAccountId: string): Promise<OnlinePaymentAccountRow | null> {
  const [row] = await db
    .select()
    .from(onlinePaymentAccount)
    .where(and(eq(onlinePaymentAccount.provider, provider), eq(onlinePaymentAccount.externalAccountId, externalAccountId)));
  return row ?? null;
}

export async function savePaymentAccount(
  userId: string,
  provider: OnlineProvider,
  externalAccountId: string,
  patch: Partial<Pick<OnlinePaymentAccountRow, "chargesEnabled" | "detailsSubmitted" | "enabled" | "secret">> = {}
): Promise<void> {
  const now = new Date();
  await db
    .insert(onlinePaymentAccount)
    .values({ id: createId(), userId, provider, externalAccountId, createdAt: now, updatedAt: now, ...patch })
    .onConflictDoUpdate({
      target: [onlinePaymentAccount.userId, onlinePaymentAccount.provider],
      set: { externalAccountId, ...patch, updatedAt: now },
    });
}

export async function updatePaymentAccountByExternalId(
  provider: OnlineProvider,
  externalAccountId: string,
  patch: Partial<Pick<OnlinePaymentAccountRow, "chargesEnabled" | "detailsSubmitted">>
): Promise<void> {
  await db
    .update(onlinePaymentAccount)
    .set({ ...patch, updatedAt: new Date() })
    .where(and(eq(onlinePaymentAccount.provider, provider), eq(onlinePaymentAccount.externalAccountId, externalAccountId)));
}

/** The invoice (owner + id) a public pay token points at. */
export async function findInvoiceByPayToken(token: string): Promise<{ id: string; userId: string } | null> {
  const [row] = await db.select({ id: invoice.id, userId: invoice.userId }).from(invoice).where(eq(invoice.payToken, token));
  return row ?? null;
}

/** The invoice's pay token, creating it (once, race-safe) with `fresh` when missing. Null = no such invoice. */
export async function ensureInvoicePayToken(userId: string, invoiceId: string, fresh: string): Promise<string | null> {
  await db
    .update(invoice)
    .set({ payToken: fresh })
    .where(and(eq(invoice.id, invoiceId), eq(invoice.userId, userId), isNull(invoice.payToken)));
  const [row] = await db
    .select({ payToken: invoice.payToken })
    .from(invoice)
    .where(and(eq(invoice.id, invoiceId), eq(invoice.userId, userId)));
  return row?.payToken ?? null;
}

export async function getInvoicePayToken(userId: string, invoiceId: string): Promise<string | null> {
  const [row] = await db
    .select({ payToken: invoice.payToken })
    .from(invoice)
    .where(and(eq(invoice.id, invoiceId), eq(invoice.userId, userId)));
  return row?.payToken ?? null;
}

/** Most recent pending checkout of this invoice started after `since` (re-used instead of opening a second one). */
export async function findRecentPendingPayment(invoiceId: string, since: Date, provider: OnlineProvider = "stripe"): Promise<OnlinePaymentRow | null> {
  const [row] = await db
    .select()
    .from(onlinePayment)
    .where(
      and(
        eq(onlinePayment.invoiceId, invoiceId),
        eq(onlinePayment.provider, provider),
        eq(onlinePayment.status, "pending"),
        gte(onlinePayment.createdAt, since)
      )
    )
    .orderBy(desc(onlinePayment.createdAt))
    .limit(1);
  return row ?? null;
}

/** Pending checkouts of one provider for an invoice started after `since` (the return-from-gateway re-check). */
export async function listPendingPayments(invoiceId: string, provider: OnlineProvider, since: Date): Promise<OnlinePaymentRow[]> {
  return db
    .select()
    .from(onlinePayment)
    .where(
      and(
        eq(onlinePayment.invoiceId, invoiceId),
        eq(onlinePayment.provider, provider),
        eq(onlinePayment.status, "pending"),
        gte(onlinePayment.createdAt, since)
      )
    )
    .orderBy(desc(onlinePayment.createdAt))
    .limit(5);
}

/** Removes a provider connection (Barion disconnect). */
export async function deletePaymentAccount(userId: string, provider: OnlineProvider): Promise<void> {
  await db.delete(onlinePaymentAccount).where(and(eq(onlinePaymentAccount.userId, userId), eq(onlinePaymentAccount.provider, provider)));
}

export async function insertOnlinePayment(
  row: Omit<OnlinePaymentRow, "id" | "status" | "paidAt" | "createdAt" | "updatedAt"> & { id?: string }
): Promise<void> {
  const now = new Date();
  await db
    .insert(onlinePayment)
    .values({ ...row, id: row.id ?? createId(), status: "pending", createdAt: now, updatedAt: now })
    .onConflictDoNothing({ target: [onlinePayment.provider, onlinePayment.externalId] });
}

export async function getOnlinePaymentByExternalId(provider: OnlineProvider, externalId: string): Promise<OnlinePaymentRow | null> {
  const [row] = await db
    .select()
    .from(onlinePayment)
    .where(and(eq(onlinePayment.provider, provider), eq(onlinePayment.externalId, externalId)));
  return row ?? null;
}

/** pending -> expired/failed (no effect on an already paid row). */
export async function closePendingOnlinePayment(provider: OnlineProvider, externalId: string, status: "expired" | "failed"): Promise<void> {
  await db
    .update(onlinePayment)
    .set({ status, updatedAt: new Date() })
    .where(and(eq(onlinePayment.provider, provider), eq(onlinePayment.externalId, externalId), eq(onlinePayment.status, "pending")));
}

export type SettleResult = "settled" | "alreadySettled" | "invoiceMissing";

/**
 * In ONE transaction: flip the checkout pending/expired -> paid (exactly once)
 * and record the payment on the row-locked invoice (paymentMethod "card").
 */
export async function settleOnlinePayment(payment: OnlinePaymentRow, paidAt: Date): Promise<SettleResult> {
  return runInTransaction(async (tx) => {
    // Lock the invoice first: two deliveries of the same payment serialize here,
    // and the second one's conditional update below then matches no row.
    const [existing] = await lockInvoicesForUpdate(tx, payment.userId, [payment.invoiceId]);
    if (!existing) return "invoiceMissing" as const;
    const claimed = await tx
      .update(onlinePayment)
      .set({ status: "paid", paidAt, updatedAt: new Date() })
      .where(and(eq(onlinePayment.id, payment.id), ne(onlinePayment.status, "paid")))
      .returning({ id: onlinePayment.id });
    if (claimed.length === 0) return "alreadySettled" as const;
    await markInvoicePaidLocked(tx, payment.userId, existing, {
      paymentMethod: "card",
      paidAmount: Number(payment.amount),
      paidAt: paidAt.toISOString(),
    });
    return "settled" as const;
  });
}
