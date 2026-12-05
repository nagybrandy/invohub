// app/api/partners/resolve+api.ts
// POST /api/partners/resolve { pickToken } — the only way to obtain the full
// address of a city-only search hit (spec 2026-12-05 §4.2). The token is
// HMAC-signed, viewer-bound and short-lived; without PARTNER_PICK_TOKEN_SECRET
// the route fails closed (503). Visibility is re-checked at resolve time by
// looking the taxpayer up again.
import { requireSession } from "@/lib/api/session";
import { getCompanyByUserId } from "@/lib/companies/service";
import { recordPartnerAudit } from "@/lib/partners/audit";
import { noStoreJson } from "@/lib/partners/http";
import { pickTokenSecret, verifyPickToken } from "@/lib/partners/pick-token";
import { checkPartnerRateLimit } from "@/lib/partners/rate-limit";
import { createPartnerSearchSources } from "@/lib/partners/sources";
import type { PartnerResolveResponse } from "@/lib/partners/types";

export async function POST(request: Request) {
  const session = await requireSession(request);
  if (!session) return noStoreJson({ error: "Unauthorized" }, 401);
  const viewer = session.user.id;

  const secret = pickTokenSecret();
  if (!secret) return noStoreJson({ error: "resolve_unavailable" }, 503);

  let token: unknown;
  try {
    token = ((await request.json()) as { pickToken?: unknown } | null)?.pickToken;
  } catch {
    token = undefined;
  }
  const verdict = typeof token === "string" ? verifyPickToken(token, viewer, secret) : null;
  if (!verdict || !verdict.ok) return noStoreJson({ error: "invalid_token" }, 403);
  const { source, taxNumberBase } = verdict.payload;

  try {
    const limit = await checkPartnerRateLimit(viewer, "resolve");
    if (!limit.allowed) {
      await recordPartnerAudit({ viewerUserId: viewer, action: "rate_limited", source: "resolve" });
      return noStoreJson(
        { error: "rate_limited", retryAfterSeconds: limit.retryAfterSeconds },
        429,
        { "Retry-After": String(limit.retryAfterSeconds) }
      );
    }
  } catch {
    return noStoreJson({ error: "rate_limit_unavailable" }, 500);
  }

  // The network source (other InvoHub accounts) is not served yet.
  if (source === "network") return noStoreJson({ error: "not_found" }, 404);

  let found;
  try {
    const company = await getCompanyByUserId(viewer);
    found = await createPartnerSearchSources(company).nav(taxNumberBase);
  } catch {
    return noStoreJson({ error: "resolve_failed" }, 502);
  }
  if (!found || !found.name.trim()) return noStoreJson({ error: "not_found" }, 404);

  try {
    await recordPartnerAudit({ viewerUserId: viewer, action: "resolve", source, targetTaxBase: taxNumberBase });
  } catch {
    return noStoreJson({ error: "audit_failed" }, 500);
  }

  const body: PartnerResolveResponse = {
    name: found.name,
    taxNumber: found.taxNumber,
    zipCode: found.zipCode ?? "",
    city: found.city ?? "",
    address: found.address ?? "",
    country: found.country || "HU",
  };
  return noStoreJson(body);
}
