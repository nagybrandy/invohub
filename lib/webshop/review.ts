// lib/webshop/review.ts
// Session-side review list for webshop drafts (spec §10.2). Drafts only: an
// order is never finalized here without the user's explicit "Kiállítás".
// Issuing goes through the same finalize path as the composer and keeps the
// existing NAV auto-submit gating (lib/nav is not touched).
import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { webshopConnection, webshopOrderLink } from "@/db/schema";
import { deleteDraftInvoiceById, finalizeInvoice, getInvoiceById, markInvoicePaid } from "@/lib/invoices/service";
import { autoSubmitToNavOnFinalize } from "@/lib/nav/auto-submit";
import { hasBlocking, refreshReasons } from "@/lib/webshop/review-reasons";
import type { ReviewReason } from "@/lib/webshop/types";

const REVIEW_LIMIT = 200;

export type ReviewItem = {
  /** The order link id (not the invoice id). */
  id: string;
  invoiceId: string | null;
  connectionId: string;
  shopName: string;
  orderNumber: string | null;
  buyerName: string;
  orderTotal: string | null;
  currency: string | null;
  paid: boolean;
  reasons: ReviewReason[];
  blocking: boolean;
  createdAt: string;
};

export type ReviewList = {
  items: ReviewItem[];
  /** Reason code -> number of listed drafts carrying it (unfiltered). */
  counts: Record<string, number>;
  total: number;
};

async function loadDraftLinks(userId: string) {
  return (await db
    .select({ link: webshopOrderLink, connectionName: webshopConnection.name })
    .from(webshopOrderLink)
    .innerJoin(webshopConnection, eq(webshopConnection.id, webshopOrderLink.connectionId))
    .where(and(eq(webshopOrderLink.userId, userId), eq(webshopOrderLink.state, "draft")))
    .orderBy(desc(webshopOrderLink.createdAt))
    .limit(REVIEW_LIMIT)) as { link: typeof webshopOrderLink.$inferSelect; connectionName: string }[];
}

async function findDraftLink(userId: string, linkId: string) {
  const [row] = await db
    .select()
    .from(webshopOrderLink)
    .where(
      and(eq(webshopOrderLink.id, linkId), eq(webshopOrderLink.userId, userId), eq(webshopOrderLink.state, "draft")),
    )
    .limit(1);
  return row as typeof webshopOrderLink.$inferSelect | undefined;
}

export async function listReview(userId: string, filter: { reason?: string }): Promise<ReviewList> {
  const rows = await loadDraftLinks(userId);
  const all: ReviewItem[] = await Promise.all(
    rows.map(async ({ link, connectionName }) => {
      const invoice = link.invoiceId ? await getInvoiceById(userId, link.invoiceId) : null;
      const reasons = refreshReasons((link.reasons as ReviewReason[]) ?? [], invoice, link.updatedAt.toISOString());
      return {
        id: link.id,
        invoiceId: link.invoiceId,
        connectionId: link.connectionId,
        shopName: connectionName,
        orderNumber: link.externalOrderNumber,
        buyerName: invoice?.clientName ?? "",
        orderTotal: link.orderTotal,
        currency: link.currency,
        paid: Boolean(link.paidAt),
        reasons,
        blocking: hasBlocking(reasons),
        createdAt: link.createdAt.toISOString(),
      };
    }),
  );

  const counts: Record<string, number> = {};
  for (const item of all) for (const r of item.reasons) counts[r.code] = (counts[r.code] ?? 0) + 1;

  const items = filter.reason ? all.filter((i) => i.reasons.some((r) => r.code === filter.reason)) : all;
  return { items, counts, total: items.length };
}

export type IssueResult =
  | { ok: true; invoiceId: string }
  | { ok: false; reason: "not_found" | "blocking" | "buyer_address_missing" | "company_profile_incomplete" | "not_draft" };

export async function issueReviewItem(userId: string, linkId: string): Promise<IssueResult> {
  const link = await findDraftLink(userId, linkId);
  if (!link || !link.invoiceId) return { ok: false, reason: "not_found" };
  const before = await getInvoiceById(userId, link.invoiceId);
  if (!before) return { ok: false, reason: "not_found" };

  const reasons = refreshReasons((link.reasons as ReviewReason[]) ?? [], before, link.updatedAt.toISOString());
  if (hasBlocking(reasons)) return { ok: false, reason: "blocking" };

  const result = await finalizeInvoice(userId, link.invoiceId);
  if (!result.ok) {
    if (result.reason === "buyer_address_missing") return { ok: false, reason: "buyer_address_missing" };
    if (result.reason === "company_profile_incomplete") return { ok: false, reason: "company_profile_incomplete" };
    if (result.reason === "not_draft") return { ok: false, reason: "not_draft" };
    return { ok: false, reason: "not_found" };
  }

  // Same step the composer's PATCH path runs after finalizing; it carries its
  // own NAV configuration/environment gating and never throws.
  await autoSubmitToNavOnFinalize(userId, before, result.invoice);
  if (link.paidAt) await markInvoicePaid(userId, link.invoiceId, { paidAt: link.paidAt.toISOString() });

  await db
    .update(webshopOrderLink)
    .set({ state: "finalized", reasons: reasons.filter((r) => !r.blocking), updatedAt: new Date() })
    .where(and(eq(webshopOrderLink.id, link.id), eq(webshopOrderLink.userId, userId)));
  return { ok: true, invoiceId: link.invoiceId };
}

export type DiscardResult = { ok: true } | { ok: false; reason: "not_found" | "not_draft" };

/** Deletes the draft invoice and marks the link discarded. Never touches the shop order. */
export async function discardReviewItem(userId: string, linkId: string): Promise<DiscardResult> {
  const link = await findDraftLink(userId, linkId);
  if (!link) return { ok: false, reason: "not_found" };
  if (link.invoiceId) {
    const deleted = await deleteDraftInvoiceById(userId, link.invoiceId);
    if (deleted === "not_draft") return { ok: false, reason: "not_draft" };
  }
  await db
    .update(webshopOrderLink)
    .set({ state: "discarded", invoiceId: null, updatedAt: new Date() })
    .where(and(eq(webshopOrderLink.id, link.id), eq(webshopOrderLink.userId, userId)));
  return { ok: true };
}
