// lib/webshop/store.ts
// Postgres implementation of WebshopStore (Drizzle). Tests mock `@/db`.
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { apiKey, webshopConnection, webshopOrderLink, webshopPendingRefund } from "@/db/schema";
import { isWebshopKeyScopes } from "@/lib/api-keys/scopes";
import { createId } from "@/lib/id";
import type {
  ConnectionRecord,
  LinkListFilter,
  LinkRecord,
  LinkState,
  WebshopStore,
} from "@/lib/webshop/store-types";
import type { ReviewReason } from "@/lib/webshop/types";

function mapLink(row: typeof webshopOrderLink.$inferSelect): LinkRecord {
  return {
    id: row.id,
    connectionId: row.connectionId,
    userId: row.userId,
    externalOrderId: row.externalOrderId,
    externalOrderNumber: row.externalOrderNumber,
    invoiceId: row.invoiceId,
    state: row.state as LinkState,
    reasons: (row.reasons as ReviewReason[]) ?? [],
    claimedAt: row.claimedAt.toISOString(),
    lastError: row.lastError,
    orderTotal: row.orderTotal,
    currency: row.currency,
    paidAt: row.paidAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    refundState: row.refundState,
    refundPayload: row.refundPayload,
  };
}

/**
 * Resolves the connection bound to an API key. Only restricted keys whose
 * scopes are all webshop scopes qualify - a legacy NULL-scope (full access)
 * key is ignored even if a row points at it.
 */
export async function findConnectionByApiKeyId(apiKeyId: string): Promise<ConnectionRecord | null> {
  const [found] = await db
    .select({ connection: webshopConnection, scopes: apiKey.scopes })
    .from(webshopConnection)
    .innerJoin(apiKey, eq(apiKey.id, webshopConnection.apiKeyId))
    .where(eq(webshopConnection.apiKeyId, apiKeyId))
    .limit(1);
  if (!found || !isWebshopKeyScopes(found.scopes ?? null)) return null;
  const row = found.connection;
  return {
    id: row.id,
    userId: row.userId,
    name: row.name,
    status: row.status,
    settings: (row.settings as ConnectionRecord["settings"]) ?? {},
    createdAt: row.createdAt.toISOString(),
  };
}

/**
 * Records a refund/cancel notice on the link (notification only; the invoice is
 * never touched). `reasons` is written only when provided.
 */
export async function recordRefund(
  linkId: string,
  patch: { refundState: "reported"; refundPayload: unknown; reasons?: ReviewReason[] }
): Promise<void> {
  await db
    .update(webshopOrderLink)
    .set({
      refundState: patch.refundState,
      refundPayload: patch.refundPayload,
      ...(patch.reasons ? { reasons: patch.reasons } : {}),
      updatedAt: new Date(),
    })
    .where(eq(webshopOrderLink.id, linkId));
}

/** Parks a refund notice for an order that has not been received yet (idempotent per refund id). */
export async function savePendingRefund(connectionId: string, orderId: string, notice: { refundId: string }): Promise<void> {
  await db
    .insert(webshopPendingRefund)
    .values({ id: createId(), connectionId, externalOrderId: orderId, refundId: notice.refundId, payload: notice })
    .onConflictDoNothing();
}

export async function listPendingRefunds(connectionId: string, orderId: string): Promise<{ refundId: string }[]> {
  const rows = await db
    .select({ payload: webshopPendingRefund.payload })
    .from(webshopPendingRefund)
    .where(and(eq(webshopPendingRefund.connectionId, connectionId), eq(webshopPendingRefund.externalOrderId, orderId)));
  return rows.map((r) => r.payload as { refundId: string });
}

export async function deletePendingRefunds(connectionId: string, orderId: string): Promise<void> {
  await db
    .delete(webshopPendingRefund)
    .where(and(eq(webshopPendingRefund.connectionId, connectionId), eq(webshopPendingRefund.externalOrderId, orderId)));
}

/** Compare-and-set predicate: the row is still held by this claim (same claimedAt token). */
function owns(link: LinkRecord) {
  return and(eq(webshopOrderLink.id, link.id), eq(webshopOrderLink.claimedAt, new Date(link.claimedAt)));
}

export const webshopStore: WebshopStore = {
  async touchConnection(id, touch) {
    await db
      .update(webshopConnection)
      .set({
        lastSeenAt: touch.now,
        lastSeenMode: touch.mode,
        ...(touch.pluginVersion ? { pluginVersion: touch.pluginVersion } : {}),
        ...(touch.orderReceived ? { lastOrderAt: touch.now } : {}),
        // First authenticated request flips pending -> active.
        status: sql`CASE WHEN ${webshopConnection.status} = 'pending' THEN 'active' ELSE ${webshopConnection.status} END`,
        updatedAt: touch.now,
      })
      .where(eq(webshopConnection.id, id));
  },

  async claim(connectionId, userId, orderId, orderNumber, now) {
    const inserted = await db
      .insert(webshopOrderLink)
      .values({
        id: createId(),
        connectionId,
        userId,
        externalOrderId: orderId,
        externalOrderNumber: orderNumber ?? null,
        state: "processing",
        claimedAt: now,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoNothing()
      .returning();
    return inserted[0] ? mapLink(inserted[0]) : null;
  },

  async findLink(connectionId, orderId) {
    const [row] = await db
      .select()
      .from(webshopOrderLink)
      .where(and(eq(webshopOrderLink.connectionId, connectionId), eq(webshopOrderLink.externalOrderId, orderId)))
      .limit(1);
    return row ? mapLink(row) : null;
  },

  async takeOverClaim(link, now) {
    const updated = await db
      .update(webshopOrderLink)
      .set({ state: "processing", claimedAt: now, lastError: null, updatedAt: now })
      .where(owns(link))
      .returning();
    return updated[0] ? mapLink(updated[0]) : null;
  },

  async release(link) {
    // Ownership AND "no invoice yet": never deletes a newer claim or one with a draft.
    await db
      .delete(webshopOrderLink)
      .where(and(owns(link), eq(webshopOrderLink.state, "processing"), isNull(webshopOrderLink.invoiceId)));
  },

  async attachInvoice(link, invoiceId) {
    const updated = await db
      .update(webshopOrderLink)
      .set({ invoiceId, updatedAt: new Date() })
      .where(owns(link))
      .returning({ id: webshopOrderLink.id });
    return updated.length > 0;
  },

  async recordError(link, message) {
    const updated = await db
      .update(webshopOrderLink)
      .set({ lastError: message, updatedAt: new Date() })
      .where(owns(link))
      .returning({ id: webshopOrderLink.id });
    return updated.length > 0;
  },

  async complete(link, patch) {
    const updated = await db
      .update(webshopOrderLink)
      .set({
        ...(patch.state !== undefined ? { state: patch.state } : {}),
        ...(patch.invoiceId !== undefined ? { invoiceId: patch.invoiceId } : {}),
        ...(patch.reasons !== undefined ? { reasons: patch.reasons } : {}),
        ...(patch.orderSnapshot !== undefined ? { orderSnapshot: patch.orderSnapshot } : {}),
        ...(patch.orderTotal !== undefined ? { orderTotal: String(patch.orderTotal) } : {}),
        ...(patch.currency !== undefined ? { currency: patch.currency } : {}),
        ...(patch.paidAt !== undefined ? { paidAt: patch.paidAt } : {}),
        lastError: null,
        updatedAt: new Date(),
      })
      .where(owns(link))
      .returning({ id: webshopOrderLink.id });
    return updated.length > 0;
  },

  async list(userId, filter: LinkListFilter) {
    const conds = [eq(webshopOrderLink.userId, userId)];
    if (filter.connectionId) conds.push(eq(webshopOrderLink.connectionId, filter.connectionId));
    if (filter.state) conds.push(eq(webshopOrderLink.state, filter.state));
    if (filter.reason) {
      conds.push(sql`${webshopOrderLink.reasons} @> ${JSON.stringify([{ code: filter.reason }])}::jsonb`);
    }
    const where = and(...conds);
    const rows = await db
      .select()
      .from(webshopOrderLink)
      .where(where)
      .orderBy(desc(webshopOrderLink.createdAt))
      .limit(filter.limit)
      .offset(filter.offset);
    const [{ count }] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(webshopOrderLink)
      .where(where);
    return { items: rows.map(mapLink), total: Number(count) };
  },
};
