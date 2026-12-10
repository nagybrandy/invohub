// app/api/cron/subscription-invoices+api.ts
// Daily retry of subscription-fee invoices (lib/billing/subscription-invoice.ts):
// jobs still pending (e.g. recorded before the issuer account was configured),
// failed ones below the attempt cap, and stale in-progress ones.
import { isCronAuthorized } from "@/lib/api/cron-auth";
import { runSubscriptionInvoiceJobs } from "@/lib/billing/subscription-invoice";
import { alertCronFailures } from "@/lib/monitoring/cron-alert";
import { reportError } from "@/lib/monitoring/report-error";

export async function GET(request: Request) {
  // Fail closed: without a configured secret, nothing can authenticate this route.
  if (!isCronAuthorized(request)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const now = new Date();
  let result: Awaited<ReturnType<typeof runSubscriptionInvoiceJobs>>;
  try {
    result = await runSubscriptionInvoiceJobs();
  } catch (e) {
    reportError(e, { source: "cron:subscription-invoices" });
    throw e;
  }

  // Monitoring must never change the cron's response.
  try {
    for (const f of result.failures) {
      reportError(f.error, { source: "cron:subscription-invoices", jobId: f.id });
    }
    await alertCronFailures({ cron: "subscription-invoices", now, total: result.processed, failures: result.failures });
  } catch {
    // ignore
  }

  return Response.json({ processed: result.processed, counts: result.counts });
}
