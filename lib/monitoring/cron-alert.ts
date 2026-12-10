// lib/monitoring/cron-alert.ts
// Owner-facing failure summary for the Vercel crons. Sends ONE e-mail to
// OPS_ALERT_EMAIL per cron per UTC day (the ops_alert unique index is the
// dedupe). Never throws and carries no company names or tax numbers.
import { eq } from "drizzle-orm";

import { db } from "@/db";
import { opsAlert } from "@/db/schema";
import { sendEmail } from "@/lib/email/send";
import { createId } from "@/lib/id";
import { describeError, reportError } from "@/lib/monitoring/report-error";

export type CronFailure = { id: string; error: unknown };

const MAX_LISTED = 25;
const MAX_MESSAGE = 120;

/** Error class + short message, with e-mail addresses removed. */
function shortError(error: unknown): string {
  const { name, message } = describeError(error);
  const cleaned = message.replace(/[^\s@]+@[^\s@]+/g, "[redacted]").replace(/\s+/g, " ").trim();
  const clipped = cleaned.length > MAX_MESSAGE ? `${cleaned.slice(0, MAX_MESSAGE)}…` : cleaned;
  return clipped ? `${name}: ${clipped}` : name;
}

export async function alertCronFailures(input: {
  cron: string;
  now: Date;
  total: number;
  failures: CronFailure[];
}): Promise<void> {
  try {
    if (input.failures.length === 0) return;

    const to = process.env.OPS_ALERT_EMAIL?.trim();
    if (!to) {
      reportError(new Error("OPS_ALERT_EMAIL is not set; cron failure summary not sent"), {
        source: "monitoring:cron-alert",
        cron: input.cron,
        failed: input.failures.length,
      });
      return;
    }

    const alertDay = input.now.toISOString().slice(0, 10);
    const markerId = createId();
    const claimed = await db
      .insert(opsAlert)
      .values({ id: markerId, cron: input.cron, alertDay })
      .onConflictDoNothing()
      .returning({ id: opsAlert.id });
    if (claimed.length === 0) return; // already alerted for this cron today

    const release = async () => {
      try {
        await db.delete(opsAlert).where(eq(opsAlert.id, markerId));
      } catch {
        // best effort: worst case no retry alert today
      }
    };

    const listed = input.failures.slice(0, MAX_LISTED);
    const lines = listed.map((f) => `- ${f.id}: ${shortError(f.error)}`);
    if (input.failures.length > listed.length) {
      lines.push(`... and ${input.failures.length - listed.length} more`);
    }
    const runAt = input.now.toISOString();
    const summary = `${input.failures.length} / ${input.total} failed`;
    const text = [
      `Cron: ${input.cron}`,
      `Run time: ${runAt}`,
      `Failed: ${summary}`,
      "",
      ...lines,
    ].join("\n");

    try {
      const result = await sendEmail({
        to,
        subject: `[InvoHub] ${input.cron} cron: ${summary}`,
        html: `<pre>${text.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</pre>`,
        text,
      });
      if (!result.ok) {
        reportError(new Error("cron failure summary e-mail was not sent"), {
          source: "monitoring:cron-alert",
          cron: input.cron,
        });
        await release();
      }
    } catch (e) {
      reportError(e, { source: "monitoring:cron-alert", cron: input.cron });
      await release();
    }
  } catch (e) {
    reportError(e, { source: "monitoring:cron-alert", cron: input.cron });
  }
}
