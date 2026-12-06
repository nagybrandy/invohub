// app/api/cron/nav-receipt-report+api.ts
// Auth + delegation only — the actual logic (bounded 3-day Budapest-calendar
// backfill, per-day idempotency, retry-in-place) lives in
// lib/nav-receipt/daily-report-run.ts, mirroring how
// app/api/reminders/run+api.ts delegates to lib/reminders/process.ts.
import { alertCronFailures } from "@/lib/monitoring/cron-alert";
import { reportError } from "@/lib/monitoring/report-error";
import { runDailyReceiptReports } from "@/lib/nav-receipt/daily-report-run";

export async function GET(request: Request) {
  const authHeader = request.headers.get("authorization");
  const cronSecret = process.env.CRON_SECRET;
  // Fail closed: without a configured secret, nothing can authenticate this route.
  if (!cronSecret || authHeader !== `Bearer ${cronSecret}`) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const now = new Date();
  let result: Awaited<ReturnType<typeof runDailyReceiptReports>>;
  try {
    result = await runDailyReceiptReports();
  } catch (e) {
    reportError(e, { source: "cron:nav-receipt-report" });
    throw e;
  }

  // Monitoring must never change the cron's response: alertCronFailures
  // swallows its own errors, the try/catch is belt and braces.
  try {
    const failed = result.results.filter((r) => r.status === "failed");
    for (const f of failed) {
      reportError(new Error(f.error ?? "receipt report failed"), {
        source: "cron:nav-receipt-report",
        companyId: f.companyId,
        reportDate: f.reportDate,
      });
    }
    await alertCronFailures({
      cron: "nav-receipt-report",
      now,
      total: result.companiesProcessed,
      failures: failed.map((f) => ({ id: f.companyId, error: f.error ?? "failed" })),
    });
  } catch {
    // ignore
  }

  return Response.json(result);
}
