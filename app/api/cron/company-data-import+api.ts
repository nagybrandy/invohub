// app/api/cron/company-data-import+api.ts
// C2: nightly import of the licensed company-data provider into the shared
// company_directory (logic: lib/company/bulk-import.ts). No licensed provider
// exists until C4, so this skips everywhere except non-production runs with
// COMPANY_DATA_PROVIDER=mock. Not in vercel.json yet: C4 registers it.
//   ?full=1      load the full data set instead of the last 48 h of changes
//   ?cursor=<c>  resume a run that stopped at its page limit
import { isCronAuthorized } from "@/lib/api/cron-auth";
import { runCompanyBulkImport } from "@/lib/company/bulk-import";
import { bulkImportStore } from "@/lib/company/bulk-import-server";
import { excludedBases } from "@/lib/company/exclusions";
import { resolveCompanyDataProvider } from "@/lib/company/providers";
import { reportError } from "@/lib/monitoring/report-error";

const WINDOW_MS = 48 * 60 * 60 * 1000;

export async function GET(request: Request) {
  if (!isCronAuthorized(request)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  const provider = resolveCompanyDataProvider();
  if (!provider) return Response.json({ skipped: "no_provider" });

  const params = new URL(request.url).searchParams;
  const since = params.get("full") === "1" ? null : new Date(Date.now() - WINDOW_MS);
  const cursor = params.get("cursor") || undefined;
  try {
    const result = await runCompanyBulkImport({ provider, store: bulkImportStore, since, cursor, isExcluded: excludedBases });
    return Response.json({ provider: provider.id, ...result });
  } catch (e) {
    reportError(e, { source: "cron:company-data-import", provider: provider.id });
    throw e;
  }
}
