// app/api/partners/search+api.ts
// GET /api/partners/search?q= — the remote half of the composer's unified
// partner field (spec 2026-12-05 §4): the shared company directory and NAV by
// adószám. Own partners are filtered client-side and never served here. All
// privacy rules are enforced in lib/partners/search.ts; this route only adds
// auth, the per-account rate limit and the (awaited) audit row.
import { requireSession } from "@/lib/api/session";
import { getCompanyByUserId } from "@/lib/companies/service";
import { recordPartnerAudit } from "@/lib/partners/audit";
import { noStoreJson } from "@/lib/partners/http";
import { pickTokenSecret } from "@/lib/partners/pick-token";
import { MIN_QUERY_CHARS, normalizePartnerQuery } from "@/lib/partners/query";
import { checkPartnerRateLimit } from "@/lib/partners/rate-limit";
import { searchPartners } from "@/lib/partners/search";
import { createPartnerSearchSources } from "@/lib/partners/sources";

export async function GET(request: Request) {
  const session = await requireSession(request);
  if (!session) return noStoreJson({ error: "Unauthorized" }, 401);
  const viewer = session.user.id;

  // Short / wildcard-only queries never reach a source, the limiter or the audit.
  const query = normalizePartnerQuery(new URL(request.url).searchParams.get("q") ?? "");
  if (query.length < MIN_QUERY_CHARS) {
    return noStoreJson({ error: "query_too_short", minChars: MIN_QUERY_CHARS }, 400);
  }

  try {
    const limit = await checkPartnerRateLimit(viewer, "search");
    if (!limit.allowed) {
      await recordPartnerAudit({ viewerUserId: viewer, action: "rate_limited", query });
      return noStoreJson(
        { error: "rate_limited", retryAfterSeconds: limit.retryAfterSeconds },
        429,
        { "Retry-After": String(limit.retryAfterSeconds) }
      );
    }
  } catch {
    return noStoreJson({ error: "rate_limit_unavailable" }, 500);
  }

  let outcome;
  try {
    const company = await getCompanyByUserId(viewer);
    outcome = await searchPartners(
      { userId: viewer, query, company },
      { sources: createPartnerSearchSources(company), pickSecret: pickTokenSecret() }
    );
  } catch {
    // Never echo the cause: it may carry connection details.
    return noStoreJson({ error: "search_failed" }, 502);
  }
  if (!outcome.ok) return noStoreJson({ error: outcome.error, minChars: MIN_QUERY_CHARS }, 400);

  try {
    // Awaited: a failed audit write fails the request — no unaudited cross-account read.
    await recordPartnerAudit({
      viewerUserId: viewer,
      action: "search",
      query: outcome.normalizedQuery,
      resultCounts: outcome.counts as Record<string, number>,
    });
  } catch {
    return noStoreJson({ error: "audit_failed" }, 500);
  }
  return noStoreJson(outcome.response);
}
