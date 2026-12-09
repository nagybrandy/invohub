// lib/api/rate-limit-shared.ts
// Global fixed-window rate limiter backed by Neon Postgres (table
// rate_limit_bucket). One atomic upsert per check, so every serverless
// instance sees the same counter. Fails OPEN: if the DB is slow or down we
// fall back to the per-instance in-memory limiter and report the error —
// a rate-limit outage must never take the API down.
import { lt, sql } from "drizzle-orm";

import { rateLimitBucket } from "@/db/schema";
import { checkRateLimit, type RateLimitResult } from "@/lib/api/rate-limit";
import { reportError } from "@/lib/monitoring/report-error";

const DEFAULT_TIMEOUT_MS = 1500;
/** Chance per check of sweeping expired rows (no cron needed). */
const CLEANUP_PROBABILITY = 0.01;

class RateLimitTimeoutError extends Error {
  constructor(ms: number) {
    super(`rate-limit DB call timed out after ${ms}ms`);
    this.name = "RateLimitTimeoutError";
  }
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new RateLimitTimeoutError(ms)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

// `@/db` throws at import time without DATABASE_URL, so load it lazily: a
// misconfigured environment then degrades to the memory fallback instead of
// breaking every module that imports this limiter.
function getDb(): typeof import("@/db").db {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require("@/db").db;
}

async function incrementBucket(key: string, windowStart: number, windowMs: number): Promise<number> {
  const db = getDb();
  const rows = await db
    .insert(rateLimitBucket)
    .values({
      key,
      windowStart: new Date(windowStart),
      count: 1,
      // keep rows a little past the window so clock skew can't resurrect one
      expiresAt: new Date(windowStart + windowMs * 2),
    })
    .onConflictDoUpdate({
      target: [rateLimitBucket.key, rateLimitBucket.windowStart],
      set: { count: sql`${rateLimitBucket.count} + 1` },
    })
    .returning({ count: rateLimitBucket.count });
  const count = rows[0]?.count;
  if (typeof count !== "number") throw new Error("rate-limit upsert returned no row");
  return count;
}

async function sweepExpired(): Promise<void> {
  try {
    const db = getDb();
    await db.delete(rateLimitBucket).where(lt(rateLimitBucket.expiresAt, new Date()));
  } catch {
    // best effort
  }
}

/**
 * Same contract as checkRateLimit, but the counter is shared across
 * instances. `limit` requests are allowed per fixed window of `windowMs`.
 */
export async function checkRateLimitShared(
  key: string,
  limit: number,
  windowMs: number,
  options: { timeoutMs?: number } = {}
): Promise<RateLimitResult> {
  const now = Date.now();
  const windowStart = Math.floor(now / windowMs) * windowMs;
  try {
    const count = await withTimeout(
      incrementBucket(key, windowStart, windowMs),
      options.timeoutMs ?? DEFAULT_TIMEOUT_MS
    );
    if (Math.random() < CLEANUP_PROBABILITY) await sweepExpired();
    if (count <= limit) return { allowed: true, retryAfterSeconds: 0 };
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((windowStart + windowMs - now) / 1000)),
    };
  } catch (error) {
    reportError(error, { source: "rate-limit:shared", fallback: "memory" });
    return checkRateLimit(key, limit, windowMs);
  }
}
