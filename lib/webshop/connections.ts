// lib/webshop/connections.ts
// Session-side management of webshop connections (spec §10.1): list, create
// (key shown once), rotate key, disconnect. The secret is generated and
// hashed by lib/api-keys/service.ts; it is returned from create/rotate only
// and is never stored in plain text, logged, or part of the list view.
import { and, count, desc, eq, gte, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import { runInTransaction } from "@/db/transaction";
import { apiKey, webshopConnection, webshopOrderLink } from "@/db/schema";
import { createApiKey, revokeApiKey } from "@/lib/api-keys/service";
import { createId } from "@/lib/id";
import { deriveConnectionStatus, type ConnectionDisplayStatus } from "@/lib/webshop/connection-status";
import { isAvailablePlatform, normalizeShopUrl } from "@/lib/webshop/platforms";

export const WEBSHOP_KEY_SCOPES = ["webshop:orders", "webshop:taxpayer"];

export class WebshopValidationError extends Error {
  constructor(public readonly code: "invalidPlatform" | "invalidUrl" | "invalidName") {
    super(code);
  }
}

export type ConnectionView = {
  id: string;
  platform: string;
  name: string;
  shopUrl: string;
  displayStatus: ConnectionDisplayStatus;
  /** `ih_pk_…4f2a`; null once the key was revoked. */
  maskedKey: string | null;
  pluginVersion: string | null;
  lastSeenAt: string | null;
  lastOrderAt: string | null;
  createdAt: string;
  /** This calendar month. */
  counters: { received: number; drafts: number; finalized: number };
};

export function maskPublicKey(publicKey: string | null | undefined): string | null {
  if (!publicKey) return null;
  return `ih_pk_…${publicKey.slice(-4)}`;
}

export async function listConnections(userId: string, now: Date = new Date()): Promise<ConnectionView[]> {
  const rows = await db
    .select({ connection: webshopConnection, publicKey: apiKey.publicKey })
    .from(webshopConnection)
    .leftJoin(apiKey, eq(apiKey.id, webshopConnection.apiKeyId))
    .where(eq(webshopConnection.userId, userId))
    .orderBy(desc(webshopConnection.createdAt));
  if (rows.length === 0) return [];

  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const counts = (await db
    .select({
      connectionId: webshopOrderLink.connectionId,
      state: webshopOrderLink.state,
      n: sql<number>`count(*)::int`,
    })
    .from(webshopOrderLink)
    .where(and(eq(webshopOrderLink.userId, userId), gte(webshopOrderLink.createdAt, monthStart)))
    .groupBy(webshopOrderLink.connectionId, webshopOrderLink.state)) as { connectionId: string; state: string; n: number }[];

  return rows.map(({ connection: c, publicKey }) => {
    const mine = counts.filter((x) => x.connectionId === c.id);
    const n = (state: string) => mine.filter((x) => x.state === state).reduce((sum, x) => sum + Number(x.n), 0);
    return {
      id: c.id,
      platform: c.platform,
      name: c.name,
      shopUrl: c.shopUrl,
      displayStatus: deriveConnectionStatus(c, now),
      maskedKey: maskPublicKey(publicKey),
      pluginVersion: c.pluginVersion,
      lastSeenAt: c.lastSeenAt?.toISOString() ?? null,
      lastOrderAt: c.lastOrderAt?.toISOString() ?? null,
      createdAt: c.createdAt.toISOString(),
      counters: {
        received: mine.reduce((sum, x) => sum + Number(x.n), 0),
        drafts: n("draft"),
        finalized: n("finalized"),
      },
    };
  });
}

export type CreateConnectionInput = { platform: unknown; name: unknown; shopUrl: unknown };

export async function createConnection(
  userId: string,
  input: CreateConnectionInput,
): Promise<{ connectionId: string; publicKey: string; secretKey: string }> {
  if (!isAvailablePlatform(input.platform)) throw new WebshopValidationError("invalidPlatform");
  const name = typeof input.name === "string" ? input.name.trim().slice(0, 80) : "";
  if (!name) throw new WebshopValidationError("invalidName");
  const shopUrl = normalizeShopUrl(input.shopUrl);
  if (!shopUrl) throw new WebshopValidationError("invalidUrl");

  const key = await createApiKey(userId, `Webshop: ${name}`, { scopes: WEBSHOP_KEY_SCOPES });
  const now = new Date();
  try {
    const [row] = await db
      .insert(webshopConnection)
      .values({
        id: createId(),
        userId,
        platform: input.platform,
        name,
        shopUrl,
        apiKeyId: key.id,
        status: "pending",
        settings: {},
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    return { connectionId: row.id, publicKey: key.publicKey, secretKey: key.secretKey };
  } catch (error) {
    await revokeApiKey(userId, key.id);
    throw error;
  }
}

async function findOwned(userId: string, id: string) {
  const [row] = await db
    .select()
    .from(webshopConnection)
    .where(and(eq(webshopConnection.id, id), eq(webshopConnection.userId, userId)))
    .limit(1);
  return row ?? null;
}

export class WebshopConflictError extends Error {
  constructor() {
    super("conflict");
  }
}

/**
 * New key in, old key deleted at once - in ONE transaction, with the swap
 * guarded on the key we read (a concurrent rotate/disconnect makes the guard
 * match nothing -> WebshopConflictError). Null when the connection is unknown
 * or disconnected.
 */
export async function rotateConnectionKey(
  userId: string,
  id: string,
): Promise<{ publicKey: string; secretKey: string } | null> {
  const existing = await findOwned(userId, id);
  if (!existing || existing.status === "disabled" || !existing.apiKeyId) return null;
  const oldKeyId = existing.apiKeyId;

  const key = await createApiKey(userId, `Webshop: ${existing.name}`, { scopes: WEBSHOP_KEY_SCOPES });
  try {
    await runInTransaction(async (tx) => {
      const swapped = await tx
        .update(webshopConnection)
        .set({ apiKeyId: key.id, updatedAt: new Date() })
        .where(
          and(
            eq(webshopConnection.id, id),
            eq(webshopConnection.userId, userId),
            eq(webshopConnection.apiKeyId, oldKeyId),
          ),
        )
        .returning({ id: webshopConnection.id });
      if (swapped.length === 0) throw new WebshopConflictError();
      await tx.delete(apiKey).where(and(eq(apiKey.id, oldKeyId), eq(apiKey.userId, userId)));
    });
  } catch (error) {
    await revokeApiKey(userId, key.id);
    throw error;
  }
  return { publicKey: key.publicKey, secretKey: key.secretKey };
}

/** Revokes the key immediately; the connection, its order links, invoices and drafts stay. */
export async function disableConnection(userId: string, id: string): Promise<boolean> {
  const existing = await findOwned(userId, id);
  if (!existing) return false;
  if (existing.apiKeyId) await revokeApiKey(userId, existing.apiKeyId);
  await db
    .update(webshopConnection)
    .set({ status: "disabled", apiKeyId: null, updatedAt: new Date() })
    .where(and(eq(webshopConnection.id, id), eq(webshopConnection.userId, userId)));
  return true;
}

/** The account's live (not disconnected) webshop connections, for the plan's webshop limit. */
export async function countConnections(userId: string): Promise<number> {
  const [row] = (await db
    .select({ n: count() })
    .from(webshopConnection)
    .where(and(eq(webshopConnection.userId, userId), ne(webshopConnection.status, "disabled")))) as { n: number }[];
  return Number(row?.n ?? 0);
}
