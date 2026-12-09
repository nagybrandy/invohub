// lib/analytics/track.ts
// Writes one product-analytics event (plan 2026-12-09 §3.1). Call it with
// `await` AFTER the action succeeded. It never throws: analytics must never
// fail a user's request. Invalid props are dropped and reported (without the
// offending value). A user who objected (user.analytics_opt_out_at, GDPR 21)
// is still counted, but without any id that points back to them.
import { eq } from "drizzle-orm";

import { db } from "@/db";
import { appEvent, user } from "@/db/schema";
import { type EventName, type PropsOf, validateEventProps } from "@/lib/analytics/events";
import { createId } from "@/lib/id";
import { reportError } from "@/lib/monitoring/report-error";

export type TrackContext = {
  /** The person the event is about; omit for anonymous page views. */
  userId?: string | null;
  /** Billing account / workspace when it differs from userId. */
  accountId?: string | null;
  /** Who acted when not the user themself (workspace member, admin). */
  actorId?: string | null;
  /** Opaque id of the touched row (invoice id, …). Never shown as content. */
  entityId?: string | null;
  platform?: "web" | "ios" | "android" | "server" | "cron" | "api";
};

async function hasObjected(userId: string): Promise<boolean> {
  const [row] = await db
    .select({ optOut: user.analyticsOptOutAt })
    .from(user)
    .where(eq(user.id, userId))
    .limit(1);
  return Boolean(row?.optOut);
}

export async function track<N extends EventName>(
  name: N,
  ctx: TrackContext,
  props?: PropsOf<N>,
): Promise<void> {
  try {
    const checked = validateEventProps(name, props);
    if (!checked.ok) {
      reportError(new Error(`analytics: ${checked.error}`), { source: "analytics:track" });
      return;
    }
    const userId = ctx.userId ?? null;
    const anonymize = userId !== null && (await hasObjected(userId));
    await db.insert(appEvent).values({
      id: createId(),
      name,
      userId: anonymize ? null : userId,
      accountId: anonymize ? null : (ctx.accountId ?? null),
      actorId: anonymize ? null : (ctx.actorId ?? null),
      entityId: anonymize ? null : (ctx.entityId ?? null),
      platform: ctx.platform ?? null,
      props: checked.props,
    });
  } catch (e) {
    reportError(e, { source: "analytics:track", event: name });
  }
}
