// lib/api/api-key-auth.ts
// Authenticates external API requests via public + secret key pair.
import { authenticateApiKey, type ApiKeyRecord } from "@/lib/api-keys/service";
import { parseApiKeyCredentials } from "@/lib/api-keys/credentials";
import { isWebshopKeyScopes, keyAllows, type ApiKeyScope } from "@/lib/api-keys/scopes";
import { assertCanUseFeature } from "@/lib/billing/enforce";
import { PlanFeatureNotIncludedError, planFeatureResponse } from "@/lib/billing/errors";
import { recordWebshopAuthFailure } from "@/lib/webshop/auth-failure";
import { checkRateLimitShared } from "@/lib/api/rate-limit-shared";

export { parseApiKeyCredentials };

export type ApiKeyAuthResult =
  | { ok: true; apiKey: ApiKeyRecord; userId: string }
  | { ok: false; response: Response };

export function unauthorizedApiKeyResponse(message = "Invalid API key.") {
  return Response.json({ error: message }, { status: 401 });
}

export async function requireApiKey(request: Request): Promise<ApiKeyAuthResult> {
  const credentials = parseApiKeyCredentials(request);
  if (!credentials) {
    return {
      ok: false,
      response: unauthorizedApiKeyResponse(
        "Missing API credentials. Use Authorization: Bearer <publicKey>:<secretKey> or X-InvoHub-Public-Key + X-InvoHub-Secret-Key headers."
      ),
    };
  }

  const record = await authenticateApiKey(
    credentials.publicKey,
    credentials.secretKey
  );

  if (!record) {
    // Public part only; stamps a webshop connection's lastAuthFailureAt (throttled, best effort).
    await recordWebshopAuthFailure(credentials.publicKey);
    return { ok: false, response: unauthorizedApiKeyResponse() };
  }

  return { ok: true, apiKey: record, userId: record.userId };
}

export function jsonApiResponse(data: unknown, status = 200) {
  // `partnerAutoSave` is a transient UI hint set by upsertInvoice for session
  // routes; the public v1 response shape must not change.
  const body = JSON.stringify(data, (key, value) => (key === "partnerAutoSave" ? undefined : value));
  return new Response(body, { status, headers: { "Content-Type": "application/json" } });
}

/** Reasonable default: a single API key can make 120 v1 requests per minute. */
const V1_RATE_LIMIT = 120;
const V1_RATE_LIMIT_WINDOW_MS = 60_000;

function rateLimitedResponse(retryAfterSeconds: number) {
  return Response.json(
    { error: "Rate limit exceeded. Try again later.", code: "rateLimited" },
    { status: 429, headers: { "Retry-After": String(Math.max(1, retryAfterSeconds)) } }
  );
}

/**
 * Every v1 route (app/api/v1/**) should authenticate with this instead of
 * the bare requireApiKey — same auth check, plus a per-API-key rate limit
 * (see lib/api/rate-limit.ts) so a single leaked/misbehaving key can't
 * hammer the API unthrottled.
 */
export async function requireApiKeyForV1(
  request: Request,
  options: { scope?: ApiKeyScope } = {}
): Promise<ApiKeyAuthResult> {
  const auth = await requireApiKey(request);
  if (!auth.ok) return auth;

  // Default-deny: a restricted key only passes on a route that declares a
  // scope the key holds. Legacy keys (scopes === null) are unaffected.
  if (!keyAllows(auth.apiKey.scopes ?? null, options.scope)) {
    await recordWebshopAuthFailure(auth.apiKey.publicKey);
    return {
      ok: false,
      response: Response.json(
        {
          error: "This API key cannot access this endpoint.",
          code: "insufficientScope",
          requiredScope: options.scope ?? null,
        },
        { status: 403 }
      ),
    };
  }

  // Plan entitlement: a full-access key needs a plan with API access.
  // Webshop-only keys are governed by the webshop limit instead.
  if (!isWebshopKeyScopes(auth.apiKey.scopes ?? null)) {
    try {
      await assertCanUseFeature(auth.userId, "api");
    } catch (error) {
      if (error instanceof PlanFeatureNotIncludedError) return { ok: false, response: planFeatureResponse(error) };
      throw error;
    }
  }

  const result = await checkRateLimitShared(`v1:${auth.apiKey.id}`, V1_RATE_LIMIT, V1_RATE_LIMIT_WINDOW_MS);
  if (!result.allowed) {
    return { ok: false, response: rateLimitedResponse(result.retryAfterSeconds) };
  }

  return auth;
}
