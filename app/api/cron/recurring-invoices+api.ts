// app/api/cron/recurring-invoices+api.ts
// Auth + delegation only; the logic lives in lib/recurring/run.ts.
// Registered in vercel.json ("0 4 * * *") by the PR that adds the issue guard
// (no teljesítés date, stale issue date); that PR is owner-gated.
import { isCronAuthorized } from "@/lib/api/cron-auth";
import { alertCronFailures } from "@/lib/monitoring/cron-alert";
import { reportError } from "@/lib/monitoring/report-error";
import { runRecurringInvoices } from "@/lib/recurring/run";
import { recurringStore } from "@/lib/recurring/store";

export async function GET(request: Request) {
  // Fail closed: without a configured secret, nothing can authenticate this route.
  if (!isCronAuthorized(request)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const now = new Date();
  let result: Awaited<ReturnType<typeof runRecurringInvoices>>;
  try {
    result = await runRecurringInvoices(now, { store: recurringStore });
  } catch (e) {
    // The run could not happen at all (the due query threw): 500 so Vercel retries.
    reportError(e, { source: "cron:recurring-invoices" });
    throw e;
  }

  // Monitoring must never change the cron's response.
  try {
    for (const f of result.failures) {
      reportError(f.error, { source: "cron:recurring-invoices", templateId: f.id });
    }
    await alertCronFailures({
      cron: "recurring-invoices",
      now,
      total: result.processed,
      failures: result.failures,
    });
  } catch {
    // ignore
  }

  const { failures: _failures, ...counts } = result;
  return Response.json(counts);
}
