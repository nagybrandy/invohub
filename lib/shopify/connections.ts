// lib/shopify/connections.ts
// Shopify connections live in the shared webshop_connection table
// (platform "shopify", shopUrl "https://<shop>.myshopify.com", no API key).
// They are resolved from the HMAC-verified shop domain, never from a payload.
import { and, eq, inArray, ne } from "drizzle-orm";
import { db } from "@/db";
import { webshopConnection, webshopOrderLink } from "@/db/schema";
import { createId } from "@/lib/id";
import type { ConnectionRecord } from "@/lib/webshop/store-types";

export const SHOPIFY_PLATFORM = "shopify";
export const shopUrlOf = (shop: string) => `https://${shop.toLowerCase()}`;
export const shopNameOf = (shop: string) => shop.toLowerCase().replace(/\.myshopify\.com$/, "");

export class ShopifyShopTakenError extends Error {
  constructor() {
    super("shopTaken");
  }
}

const live = (shop: string) =>
  and(
    eq(webshopConnection.platform, SHOPIFY_PLATFORM),
    eq(webshopConnection.shopUrl, shopUrlOf(shop)),
    ne(webshopConnection.status, "disabled")
  );

export async function findLiveShopifyConnection(shop: string): Promise<ConnectionRecord | null> {
  const [row] = await db.select().from(webshopConnection).where(live(shop)).limit(1);
  if (!row) return null;
  return {
    id: row.id,
    userId: row.userId,
    name: row.name,
    status: row.status,
    settings: (row.settings as ConnectionRecord["settings"]) ?? {},
    createdAt: row.createdAt.toISOString(),
  };
}

/** Whether this install would add a connection (for the plan's webshop limit). */
export async function isNewShopifyConnection(userId: string, shop: string): Promise<boolean> {
  const existing = await findLiveShopifyConnection(shop);
  return !existing || existing.userId !== userId;
}

/**
 * Links a shop to the account after a verified OAuth install. Re-installing on
 * the same account keeps the existing connection. A shop already connected to
 * another InvoHub account is refused (the owner disconnects there first).
 */
export async function connectShopifyShop(userId: string, shop: string, now: Date = new Date()): Promise<{ connectionId: string; created: boolean }> {
  const existing = await findLiveShopifyConnection(shop);
  if (existing) {
    if (existing.userId !== userId) throw new ShopifyShopTakenError();
    await db
      .update(webshopConnection)
      .set({ status: "active", lastSeenAt: now, lastSeenMode: "live", lastAuthFailureAt: null, updatedAt: now })
      .where(eq(webshopConnection.id, existing.id));
    return { connectionId: existing.id, created: false };
  }
  try {
    const [row] = await db
      .insert(webshopConnection)
      .values({
        id: createId(),
        userId,
        platform: SHOPIFY_PLATFORM,
        name: shopNameOf(shop),
        shopUrl: shopUrlOf(shop),
        apiKeyId: null,
        status: "active",
        settings: {},
        lastSeenAt: now,
        lastSeenMode: "live",
        createdAt: now,
        updatedAt: now,
      })
      .returning({ id: webshopConnection.id });
    return { connectionId: row.id, created: true };
  } catch (error) {
    // Lost a race on the partial unique index: someone else connected it first.
    const again = await findLiveShopifyConnection(shop);
    if (again && again.userId !== userId) throw new ShopifyShopTakenError();
    if (again) return { connectionId: again.id, created: false };
    throw error;
  }
}

/** app/uninstalled: invoices, drafts and order links stay. */
export async function disconnectShopifyShop(shop: string, now: Date = new Date()): Promise<void> {
  await db.update(webshopConnection).set({ status: "disabled", updatedAt: now }).where(live(shop));
}

async function connectionIdsOfShop(shop: string): Promise<string[]> {
  const rows = await db
    .select({ id: webshopConnection.id })
    .from(webshopConnection)
    .where(and(eq(webshopConnection.platform, SHOPIFY_PLATFORM), eq(webshopConnection.shopUrl, shopUrlOf(shop))));
  return rows.map((r) => r.id);
}

/** customers/redact: clears the buyer snapshot of these orders (the invoices themselves are kept). */
export async function redactShopifyOrders(shop: string, orderIds: string[]): Promise<void> {
  const ids = await connectionIdsOfShop(shop);
  if (!ids.length || !orderIds.length) return;
  await db
    .update(webshopOrderLink)
    .set({ orderSnapshot: null, updatedAt: new Date() })
    .where(and(inArray(webshopOrderLink.connectionId, ids), inArray(webshopOrderLink.externalOrderId, orderIds)));
}

/** shop/redact (48 h after uninstall): clears every buyer snapshot of the shop. */
export async function redactShopifyShop(shop: string): Promise<void> {
  const ids = await connectionIdsOfShop(shop);
  if (!ids.length) return;
  await db.update(webshopOrderLink).set({ orderSnapshot: null, updatedAt: new Date() }).where(inArray(webshopOrderLink.connectionId, ids));
}
