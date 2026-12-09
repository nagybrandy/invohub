// lib/webshop/review.ts
// Session-side review list for webshop drafts (spec §10.2). Drafts only: an
// order is never finalized here without the user's explicit "Kiállítás".
// Issuing goes through the same finalize path as the composer and keeps the
// existing NAV auto-submit gating (lib/nav is not touched).
import { and, desc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { invoice as invoiceTable, webshopConnection, webshopOrderLink } from "@/db/schema";
import { deleteDraftInvoiceById, finalizeInvoice, getInvoiceById, markInvoicePaid } from "@/lib/invoices/service";
import type { Invoice } from "@/lib/invoices/types";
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

/** A finalized invoice whose shop order was refunded/cancelled: the merchant must storno it by hand. */
export type ReviewRefundItem = {
  id: string;
  invoiceId: string;
  shopName: string;
  orderNumber: string | null;
  invoiceNumber: string;
};

export type ReviewList = {
  items: ReviewItem[];
  /** Finalized invoices needing a manual storno ("Sztornó szükséges"). Never auto-stornoed. */
  refunds: ReviewRefundItem[];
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

type ReviewInvoice = Pick<
  Invoice,
  "id" | "status" | "clientName" | "clientZipCode" | "clientCity" | "clientAddress" | "fulfillmentDate" | "updatedAt"
>;

/** One query for every linked invoice (no N+1). */
async function loadInvoices(userId: string, ids: string[]): Promise<Map<string, ReviewInvoice>> {
  if (ids.length === 0) return new Map();
  const rows = (await db
    .select({
      id: invoiceTable.id,
      status: invoiceTable.status,
      clientName: invoiceTable.clientName,
      clientZipCode: invoiceTable.clientZipCode,
      clientCity: invoiceTable.clientCity,
      clientAddress: invoiceTable.clientAddress,
      fulfillmentDate: invoiceTable.fulfillmentDate,
      updatedAt: invoiceTable.updatedAt,
    })
    .from(invoiceTable)
    .where(and(eq(invoiceTable.userId, userId), inArray(invoiceTable.id, ids)))) as {
    id: string;
    status: string;
    clientName: string;
    clientZipCode: string | null;
    clientCity: string | null;
    clientAddress: string | null;
    fulfillmentDate: string | null;
    updatedAt: Date;
  }[];
  return new Map(
    rows.map((r) => [
      r.id,
      {
        id: r.id,
        status: r.status as Invoice["status"],
        clientName: r.clientName,
        clientZipCode: r.clientZipCode ?? undefined,
        clientCity: r.clientCity ?? undefined,
        clientAddress: r.clientAddress ?? undefined,
        fulfillmentDate: r.fulfillmentDate ?? undefined,
        updatedAt: r.updatedAt.toISOString(),
      },
    ]),
  );
}

async function setLinkState(userId: string, linkId: string, state: "finalized" | "discarded", extra: object = {}) {
  await db
    .update(webshopOrderLink)
    .set({ state, ...extra, updatedAt: new Date() })
    .where(and(eq(webshopOrderLink.id, linkId), eq(webshopOrderLink.userId, userId)));
}

async function loadRefundItems(userId: string): Promise<ReviewRefundItem[]> {
  const rows = ((await db
    .select({ link: webshopOrderLink, connectionName: webshopConnection.name })
    .from(webshopOrderLink)
    .innerJoin(webshopConnection, eq(webshopConnection.id, webshopOrderLink.connectionId))
    .where(
      and(
        eq(webshopOrderLink.userId, userId),
        eq(webshopOrderLink.state, "finalized"),
        eq(webshopOrderLink.refundState, "reported"),
      ),
    )
    .orderBy(desc(webshopOrderLink.updatedAt))
    .limit(REVIEW_LIMIT)) ?? []) as { link: typeof webshopOrderLink.$inferSelect; connectionName: string }[];
  const ids = rows.map((r) => r.link.invoiceId).filter((id): id is string => Boolean(id));
  if (ids.length === 0) return [];
  const numbers = ((await db
    .select({ id: invoiceTable.id, invoiceNumber: invoiceTable.invoiceNumber })
    .from(invoiceTable)
    .where(and(eq(invoiceTable.userId, userId), inArray(invoiceTable.id, ids)))) ?? []) as { id: string; invoiceNumber: string }[];
  const byId = new Map(numbers.map((n) => [n.id, n.invoiceNumber]));
  return rows
    .filter((r) => r.link.invoiceId && byId.has(r.link.invoiceId))
    .map((r) => ({
      id: r.link.id,
      invoiceId: r.link.invoiceId as string,
      shopName: r.connectionName,
      orderNumber: r.link.externalOrderNumber,
      invoiceNumber: byId.get(r.link.invoiceId as string) ?? "",
    }));
}

export async function listReview(userId: string, filter: { reason?: string }): Promise<ReviewList> {
  const rows = await loadDraftLinks(userId);
  const invoices = await loadInvoices(
    userId,
    rows.map((r) => r.link.invoiceId).filter((id): id is string => Boolean(id)),
  );

  const all: ReviewItem[] = [];
  for (const { link, connectionName } of rows) {
    const invoice = link.invoiceId ? (invoices.get(link.invoiceId) ?? null) : null;
    if (link.invoiceId) {
      // Reconcile: the draft was finalized elsewhere (composer) or deleted.
      if (!invoice) {
        await setLinkState(userId, link.id, "discarded", { invoiceId: null });
        continue;
      }
      if (invoice.status !== "draft") {
        await setLinkState(userId, link.id, "finalized");
        continue;
      }
    }
    const reasons = refreshReasons((link.reasons as ReviewReason[]) ?? [], invoice as Invoice | null, link.updatedAt.toISOString());
    all.push({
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
    });
  }

  const counts: Record<string, number> = {};
  for (const item of all) for (const r of item.reasons) counts[r.code] = (counts[r.code] ?? 0) + 1;

  const items = filter.reason ? all.filter((i) => i.reasons.some((r) => r.code === filter.reason)) : all;
  const refunds = await loadRefundItems(userId);
  return { items, refunds, counts, total: items.length };
}

export type IssueResult =
  | { ok: true; invoiceId: string; paidMarkFailed?: true }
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
    if (result.reason === "not_draft") {
      // Finalized elsewhere (e.g. in the composer): the order is done, only the link is stale.
      const current = await getInvoiceById(userId, link.invoiceId);
      if (current && current.status !== "draft") {
        await setLinkState(userId, link.id, "finalized", { reasons: reasons.filter((r) => !r.blocking) });
        return { ok: true, invoiceId: link.invoiceId };
      }
      return { ok: false, reason: "not_draft" };
    }
    return { ok: false, reason: "not_found" };
  }

  // The number is consumed: record that FIRST so nothing below can leave the
  // link stuck in draft.
  await setLinkState(userId, link.id, "finalized", { reasons: reasons.filter((r) => !r.blocking) });

  // Same step the composer's PATCH path runs after finalizing; it carries its
  // own NAV configuration/environment gating and never throws.
  await autoSubmitToNavOnFinalize(userId, before, result.invoice);
  if (link.paidAt) {
    try {
      await markInvoicePaid(userId, link.invoiceId, { paidAt: link.paidAt.toISOString() });
    } catch {
      return { ok: true, invoiceId: link.invoiceId, paidMarkFailed: true };
    }
  }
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
