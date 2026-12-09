// lib/analytics/retention.ts
// Retention for app_event (plan 2026-12-09 §6): raw rows 12 months (owner
// decision 2026-12-09), then gone. Before that, each UTC day is rolled up
// into app_event_daily (counts per event name + platform, no user ids),
// which is kept indefinitely. Both run from the nightly cron.
import { lt, sql } from "drizzle-orm";

import { db } from "@/db";
import { appEvent } from "@/db/schema";

export const EVENT_RETENTION_DAYS = 365;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Deletes raw events older than the retention window; returns the count. */
export async function purgeAppEvents(now: Date = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - EVENT_RETENTION_DAYS * DAY_MS);
  const deleted = await db
    .delete(appEvent)
    .where(lt(appEvent.createdAt, cutoff))
    .returning({ id: appEvent.id });
  return deleted.length;
}

/** Re-computes one UTC day's counts (idempotent: re-running overwrites). */
export async function rollupAppEventDay(day: Date): Promise<void> {
  const start = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate()));
  const end = new Date(start.getTime() + DAY_MS);
  const dayStr = start.toISOString().slice(0, 10);
  await db.execute(sql`
    insert into "app_event_daily" ("day", "name", "platform", "count")
    select ${dayStr}::date, "name", coalesce("platform", ''), count(*)::int
    from "app_event"
    where "created_at" >= ${start.toISOString()}::timestamp and "created_at" < ${end.toISOString()}::timestamp
    group by "name", coalesce("platform", '')
    on conflict ("day", "name", "platform") do update set "count" = excluded."count"
  `);
}

/** Nightly job: roll up yesterday, then purge. Never throws. */
export async function runAnalyticsRetention(now: Date = new Date()): Promise<{ purged: number } | { error: string }> {
  try {
    await rollupAppEventDay(new Date(now.getTime() - DAY_MS));
    return { purged: await purgeAppEvents(now) };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "unknown error" };
  }
}
