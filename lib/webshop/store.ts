// lib/webshop/store.ts
// Postgres implementation of WebshopStore (Drizzle). Tests mock `@/db`.
import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { webshopConnection, webshopOrderLink } from "@/db/schema";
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
    orderTotal: row.orderTotal,
    currency: row.currency,
    paidAt: row.paidAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function findConnectionByApiKeyId(apiKeyId: string): Promise<ConnectionRecord | null> {
  const [row] = await db.select().from(webshopConnection).where(eq(webshopConnection.apiKeyId, apiKeyId)).limit(1);
  if (!row) return null;
  return {
    id: row.id,
    userId: row.userId,
    status: row.status,
    settings: (row.settings as ConnectionRecord["settings"]) ?? {},
    createdAt: row.createdAt.toISOString(),
  };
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
      .returning({ id: webshopOrderLink.id });
    return inserted.length > 0;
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
      .set({ state: "processing", claimedAt: now, updatedAt: now })
      .where(and(eq(webshopOrderLink.id, link.id), eq(webshopOrderLink.claimedAt, new Date(link.claimedAt))))
      .returning({ id: webshopOrderLink.id });
    return updated.length > 0;
  },

  async release(connectionId, orderId) {
    await db
      .delete(webshopOrderLink)
      .where(
        and(
          eq(webshopOrderLink.connectionId, connectionId),
          eq(webshopOrderLink.externalOrderId, orderId),
          eq(webshopOrderLink.state, "processing")
        )
      );
  },

  async complete(link, patch) {
    await db
      .update(webshopOrderLink)
      .set({
        ...(patch.state !== undefined ? { state: patch.state } : {}),
        ...(patch.invoiceId !== undefined ? { invoiceId: patch.invoiceId } : {}),
        ...(patch.reasons !== undefined ? { reasons: patch.reasons } : {}),
        ...(patch.orderSnapshot !== undefined ? { orderSnapshot: patch.orderSnapshot } : {}),
        ...(patch.orderTotal !== undefined ? { orderTotal: String(patch.orderTotal) } : {}),
        ...(patch.currency !== undefined ? { currency: patch.currency } : {}),
        ...(patch.paidAt !== undefined ? { paidAt: patch.paidAt } : {}),
        updatedAt: new Date(),
      })
      .where(eq(webshopOrderLink.id, link.id));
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
