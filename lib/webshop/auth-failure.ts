// lib/webshop/auth-failure.ts
// Stamps webshop_connection.last_auth_failure_at when a request presents the
// public key of a webshop connection but fails auth (wrong secret, disabled
// key, scope mismatch). Drives the "Hibás kulccsal próbálkozik" chip.
//
// Only the PUBLIC key is ever handled here (never the secret). Anything that is
// not shaped like a public key never touches the database. Writes are throttled
// to one per minute per connection. Best effort: never throws.
// Note: a rotated or disconnected key is deleted, so it can no longer be tied
// to a connection and is not stamped.
const PUBLIC_KEY_SHAPE = /^ih_pk_[0-9a-f]{32}$/;
export const AUTH_FAILURE_THROTTLE_MS = 60_000;

export type AuthFailureDeps = {
  findConnectionByPublicKey: (publicKey: string) => Promise<{ id: string } | null>;
  stamp: (connectionId: string, now: Date) => Promise<void>;
};

export function createAuthFailureRecorder(deps: AuthFailureDeps) {
  const lastStamp = new Map<string, number>();
  return async function record(publicKey: string, now: Date = new Date()): Promise<void> {
    try {
      if (!PUBLIC_KEY_SHAPE.test(publicKey)) return;
      const connection = await deps.findConnectionByPublicKey(publicKey);
      if (!connection) return;
      const last = lastStamp.get(connection.id);
      if (last !== undefined && now.getTime() - last < AUTH_FAILURE_THROTTLE_MS) return;
      lastStamp.set(connection.id, now.getTime());
      await deps.stamp(connection.id, now);
    } catch {
      // Best effort: auth failure bookkeeping must never change the 401/403 answer.
    }
  };
}

export const recordWebshopAuthFailure = createAuthFailureRecorder({
  async findConnectionByPublicKey(publicKey) {
    // Lazy imports keep this module free of a database dependency at load time.
    const [{ db }, { apiKey, webshopConnection }, { eq }] = await Promise.all([
      import("@/db"),
      import("@/db/schema"),
      import("drizzle-orm"),
    ]);
    const [row] = await db
      .select({ id: webshopConnection.id })
      .from(webshopConnection)
      .innerJoin(apiKey, eq(apiKey.id, webshopConnection.apiKeyId))
      .where(eq(apiKey.publicKey, publicKey))
      .limit(1);
    return row ?? null;
  },
  async stamp(connectionId, now) {
    const [{ db }, { webshopConnection }, { and, eq, or, isNull, lt }] = await Promise.all([
      import("@/db"),
      import("@/db/schema"),
      import("drizzle-orm"),
    ]);
    // The conditional UPDATE throttles across server instances too.
    await db
      .update(webshopConnection)
      .set({ lastAuthFailureAt: now })
      .where(
        and(
          eq(webshopConnection.id, connectionId),
          or(
            isNull(webshopConnection.lastAuthFailureAt),
            lt(webshopConnection.lastAuthFailureAt, new Date(now.getTime() - AUTH_FAILURE_THROTTLE_MS)),
          ),
        ),
      );
  },
});
