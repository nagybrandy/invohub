// app/api/cron/company-directory-backfill+api.ts
// C1: daily sweep that fills the shared company_directory from partners'
// adószám via NAV queryTaxpayer (logic: lib/company/backfill.ts). Off until the
// owner sets COMPANY_DIRECTORY_BACKFILL=on; uses only the platform's read-only
// NAV lookup account (NAV_LOOKUP_*). With NAV_LOOKUP_ENVIRONMENT=test it is a
// dry run that writes nothing.
import { isCronAuthorized } from "@/lib/api/cron-auth";
import { backfillConfigFromEnv, runDirectoryBackfill } from "@/lib/company/backfill";
import { createBackfillDeps } from "@/lib/company/backfill-server";
import { reportError } from "@/lib/monitoring/report-error";
import { resolveLookupCredentials } from "@/lib/nav/lookup-credentials";

export async function GET(request: Request) {
  if (!isCronAuthorized(request)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const config = backfillConfigFromEnv();
  if (!config.enabled) return Response.json({ skipped: "disabled" });
  const credentials = resolveLookupCredentials();
  if (!credentials) return Response.json({ skipped: "no_credentials" });

  try {
    return Response.json(await runDirectoryBackfill(createBackfillDeps(credentials, config.cap)));
  } catch (e) {
    reportError(e, { source: "cron:company-directory-backfill" });
    throw e;
  }
}
