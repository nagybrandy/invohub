// lib/admin/analytics.ts
// Read side of product analytics for the admin dashboard (plan 2026-12-09 §7).
// Reads app_event only; never joins invoice content. Every caller is behind
// requireAdminWithStepUp.
import { and, countDistinct, count, desc, eq, gte, inArray, isNotNull, sql } from "drizzle-orm";

import { db } from "@/db";
import { appEvent, subscription } from "@/db/schema";
import type { EventName } from "@/lib/analytics/events";

const DAY_MS = 24 * 60 * 60 * 1000;

export const ACTIVATION_FUNNEL: EventName[] = ["signup", "invoice_issued", "nav_submission_ok", "subscription_started"];
const TREND_EVENTS: EventName[] = ["signup", "login", "invoice_issued", "receipt_issued", "assistant_tool_call"];

export type FunnelStep = { step: EventName; users: number };
export type DailyPoint = { day: string; count: number };

/** Pure: the cohort is everyone with the first step; each step counts cohort members who reached it. */
export function computeFunnel(pairs: { userId: string; name: string }[], steps: EventName[]): FunnelStep[] {
  const byStep = new Map<string, Set<string>>();
  for (const p of pairs) {
    if (!byStep.has(p.name)) byStep.set(p.name, new Set());
    byStep.get(p.name)!.add(p.userId);
  }
  const cohort = byStep.get(steps[0]) ?? new Set<string>();
  return steps.map((step) => ({
    step,
    users: [...(byStep.get(step) ?? [])].filter((u) => cohort.has(u)).length,
  }));
}

/** Pure: zero-filled daily series for the last `days` days (UTC), oldest first. */
export function fillDailySeries(rows: DailyPoint[], days: number, now: Date): DailyPoint[] {
  const map = new Map(rows.map((r) => [r.day, Number(r.count)]));
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return Array.from({ length: days }, (_, i) => {
    const day = new Date(today - (days - 1 - i) * DAY_MS).toISOString().slice(0, 10);
    return { day, count: map.get(day) ?? 0 };
  });
}

/** Pure: props are whitelisted at write time; render them as-is. */
export function describeEvent(props: Record<string, unknown> | null | undefined): string {
  if (!props) return "";
  return Object.entries(props)
    .map(([k, v]) => `${k}=${String(v)}`)
    .join(" · ");
}

async function activeUsers(since: Date): Promise<number> {
  const [row] = await db
    .select({ n: countDistinct(appEvent.userId) })
    .from(appEvent)
    .where(and(gte(appEvent.createdAt, since), isNotNull(appEvent.userId)));
  return Number(row?.n ?? 0);
}

async function eventCount(name: EventName, since: Date): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(appEvent)
    .where(and(eq(appEvent.name, name), gte(appEvent.createdAt, since)));
  return Number(row?.n ?? 0);
}

export async function getAnalyticsOverview(now: Date = new Date()) {
  const ago = (d: number) => new Date(now.getTime() - d * DAY_MS);
  const since30 = ago(30);

  const [dau, wau, mau, signups, invoices, navOk, navErr, assistant, paying] = await Promise.all([
    activeUsers(ago(1)),
    activeUsers(ago(7)),
    activeUsers(since30),
    eventCount("signup", since30),
    eventCount("invoice_issued", since30),
    eventCount("nav_submission_ok", since30),
    eventCount("nav_submission_error", since30),
    eventCount("assistant_tool_call", since30),
    db
      .select({ n: count() })
      .from(subscription)
      .where(and(inArray(subscription.status, ["active", "trialing", "past_due"]), sql`${subscription.plan} <> 'free'`))
      .then(([r]) => Number(r?.n ?? 0)),
  ]);

  const dayExpr = sql<string>`to_char(date_trunc('day', ${appEvent.createdAt}), 'YYYY-MM-DD')`;
  const trendRows = await db
    .select({ name: appEvent.name, day: dayExpr, count: count() })
    .from(appEvent)
    .where(and(inArray(appEvent.name, TREND_EVENTS), gte(appEvent.createdAt, since30)))
    .groupBy(appEvent.name, dayExpr);
  const trends = Object.fromEntries(
    TREND_EVENTS.map((name) => [
      name,
      fillDailySeries(
        trendRows.filter((r) => r.name === name).map((r) => ({ day: r.day, count: Number(r.count) })),
        30,
        now,
      ),
    ]),
  );

  const usage = await db
    .select({ name: appEvent.name, platform: appEvent.platform, count: count() })
    .from(appEvent)
    .where(gte(appEvent.createdAt, since30))
    .groupBy(appEvent.name, appEvent.platform)
    .orderBy(desc(count()));

  const pairs = await db
    .selectDistinct({ userId: appEvent.userId, name: appEvent.name })
    .from(appEvent)
    .where(and(inArray(appEvent.name, ACTIVATION_FUNNEL), gte(appEvent.createdAt, ago(90)), isNotNull(appEvent.userId)));

  return {
    kpis: {
      activeUsers1d: dau,
      activeUsers7d: wau,
      activeUsers30d: mau,
      signups30d: signups,
      invoicesIssued30d: invoices,
      navErrorRate30d: navOk + navErr === 0 ? 0 : navErr / (navOk + navErr),
      assistantActions30d: assistant,
      payingAccounts: paying,
    },
    trends,
    usage: usage.map((u) => ({ name: u.name, platform: u.platform ?? "", count: Number(u.count) })),
    funnel90d: computeFunnel(pairs as { userId: string; name: string }[], ACTIVATION_FUNNEL),
  };
}

export async function getUserActivity(userId: string, limit = 200) {
  const rows = await db
    .select({
      id: appEvent.id,
      name: appEvent.name,
      platform: appEvent.platform,
      props: appEvent.props,
      actorId: appEvent.actorId,
      createdAt: appEvent.createdAt,
    })
    .from(appEvent)
    .where(eq(appEvent.userId, userId))
    .orderBy(desc(appEvent.createdAt))
    .limit(limit);
  return rows.map((r) => ({
    ...r,
    createdAt: r.createdAt.toISOString(),
    details: describeEvent(r.props as Record<string, unknown> | null),
  }));
}

/** Who looked at whose timeline (plan §7: admins see this log too). */
export async function getAdminAccessLog(limit = 50) {
  const rows = await db
    .select({ adminId: appEvent.userId, targetUserId: appEvent.entityId, createdAt: appEvent.createdAt })
    .from(appEvent)
    .where(eq(appEvent.name, "admin_viewed_user_activity"))
    .orderBy(desc(appEvent.createdAt))
    .limit(limit);
  return rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }));
}
