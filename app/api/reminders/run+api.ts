// app/api/reminders/run+api.ts
// Manual (POST, authenticated user) and cron (GET, Vercel cron convention) trigger for
// payment reminder processing.
import { runAnalyticsRetention } from "@/lib/analytics/retention";
import { isCronAuthorized } from "@/lib/api/cron-auth";
import { jsonResponse, requireSession, unauthorizedResponse } from "@/lib/api/session";
import { alertCronFailures } from "@/lib/monitoring/cron-alert";
import { reportError } from "@/lib/monitoring/report-error";
import { AUDIT_RETENTION_DAYS, purgePartnerAudit } from "@/lib/partners/audit";
import { processPaymentReminders } from "@/lib/reminders/process";

/** Retention for partner_search_audit (90 days). Its own try/catch: a purge failure never fails the reminders run. */
async function purgePartnerAuditSafely(): Promise<void> {
  try {
    const deleted = await purgePartnerAudit();
    console.log(`[partner-audit] purged ${deleted} rows older than ${AUDIT_RETENTION_DAYS} days`);
  } catch (e) {
    console.error(`[partner-audit] purge failed: ${e instanceof Error ? e.message : "unknown error"}`);
  }
}

/** Analytics retention (12 months raw + daily rollup). runAnalyticsRetention never throws. */
async function runAnalyticsRetentionSafely(): Promise<void> {
  const result = await runAnalyticsRetention();
  if ("error" in result) console.error(`[analytics] retention failed: ${result.error}`);
  else console.log(`[analytics] purged ${result.purged} events older than 12 months`);
}

/** Never fails the run: reportError and alertCronFailures both swallow their own errors. */
async function alertOwnerSafely(failures: { id: string; error: unknown }[], total: number): Promise<void> {
  try {
    for (const f of failures) reportError(f.error, { source: "cron:reminders", userId: f.id });
    await alertCronFailures({ cron: "reminders", now: new Date(), total, failures });
  } catch {
    // ignore
  }
}

/**
 * The run isolates per-user and per-invoice failures itself and reports them
 * in `failed`/`errors` with a 200 — one permanently undeliverable address
 * must not mark every nightly cron job as failed. Only a run that could not
 * happen at all (e.g. the schedule query itself fails) answers 500, which is
 * the signal Vercel retries on.
 */
async function runReminders(userId?: string): Promise<Response> {
  try {
    // Call it argument-free for a whole-instance run: `undefined` and "no
    // argument" mean the same thing to the function, but only the latter
    // reads as "every user" at the call site.
    const result = userId === undefined
      ? await processPaymentReminders()
      : await processPaymentReminders(userId);
    // Whole-instance (cron) runs also apply the partner-search audit retention.
    if (userId === undefined) await purgePartnerAuditSafely();
    if (userId === undefined) await runAnalyticsRetentionSafely();
    const { failures, usersTotal, ...publicResult } = result;
    // Whole-instance (cron) runs also send the owner failure summary.
    if (userId === undefined) await alertOwnerSafely(failures ?? [], usersTotal ?? 0);
    return jsonResponse(publicResult);
  } catch (e) {
    reportError(e, { source: "cron:reminders" });
    const message = e instanceof Error && e.message ? e.message : "Unknown error";
    console.error(`[reminders] run failed: ${message}`);
    return jsonResponse({ error: message }, 500);
  }
}

function isAuthorizedCronRequest(request: Request): boolean {
  return isCronAuthorized(request);
}

// Vercel cron sends `Authorization: Bearer $CRON_SECRET` on every scheduled GET request.
// https://vercel.com/docs/cron-jobs/manage-cron-jobs#securing-cron-jobs
export async function GET(request: Request) {
  if (!isAuthorizedCronRequest(request)) {
    return unauthorizedResponse();
  }

  return runReminders();
}

export async function POST(request: Request) {
  if (isAuthorizedCronRequest(request)) {
    return runReminders();
  }

  const session = await requireSession(request);
  if (!session) return unauthorizedResponse();

  return runReminders(session.user.id);
}
