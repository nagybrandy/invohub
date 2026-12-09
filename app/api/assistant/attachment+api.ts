// app/api/assistant/attachment+api.ts
// Stages a logo file for the chat. Gates, in the chat route's order: session ->
// kill switch / allow-list (404) -> per-account rate limit -> body size cap ->
// the SAME validator as the settings upload (magic bytes, <= 500 KB, SVG
// reject-on-sight). Returns only { id, mime, size }: the model is told the same
// three things and nothing else. Bytes and file names never reach it.
import { aiConsentPersonId, aiConsentRequiredResponse, hasAiConsent } from "@/lib/assistant/consent";
import { checkRateLimitShared } from "@/lib/api/rate-limit-shared";
import { jsonResponse, requireSession, unauthorizedResponse } from "@/lib/api/session";
import { assistantRateLimitPerMinute, isAssistantEnabledFor } from "@/lib/assistant/config";
import { createAttachment } from "@/lib/assistant/attachments";
import { LOGO_MAX_BYTES, validateLogoUpload, type LogoErrorCode } from "@/lib/companies/logo-validation";

// base64 inflates by 4/3; leave headroom for the JSON envelope (as app/api/company/logo+api.ts).
const MAX_BODY_BYTES = Math.ceil((LOGO_MAX_BYTES * 4) / 3) + 1024;

const STATUS: Record<LogoErrorCode, number> = { empty: 400, tooLarge: 413, unsupportedType: 415, unsafeSvg: 415 };

type SessionLike = { user: { id: string; email?: string | null }; scope?: { actorId?: string } };

export async function POST(request: Request) {
  const session = (await requireSession(request)) as SessionLike | null;
  if (!session) return unauthorizedResponse();

  const userId = session.user.id;
  const who = { accountId: userId, actorId: session.scope?.actorId, email: session.user.email ?? undefined };
  if (!isAssistantEnabledFor(who)) return jsonResponse({ error: "Not found" }, 404);

  // App Store 5.1.2(i): nothing reaches the AI provider before the person agreed.
  if (!(await hasAiConsent(aiConsentPersonId(session)))) return aiConsentRequiredResponse();

  const limit = await checkRateLimitShared(`assistant:${userId}`, assistantRateLimitPerMinute(), 60_000);
  if (!limit.allowed) {
    return Response.json(
      { error: "Too many requests. Try again shortly.", code: "rate_limited" },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } },
    );
  }

  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) return jsonResponse({ error: "Too large.", code: "tooLarge" }, 413);

  let base64: unknown;
  try {
    // Only `base64` is read; anything else (a userId, a file name) is ignored.
    base64 = ((await request.json()) as { base64?: unknown } | null)?.base64;
  } catch {
    base64 = undefined;
  }
  if (typeof base64 !== "string") return jsonResponse({ error: "A base64 file is required.", code: "invalidBody" }, 400);
  if (base64.length > MAX_BODY_BYTES) return jsonResponse({ error: "Too large.", code: "tooLarge" }, 413);

  const payload = base64.replace(/^data:[^,]*;base64,/, "").replace(/\s+/g, "");
  const result = validateLogoUpload(Buffer.from(payload, "base64"));
  if (!result.ok) return jsonResponse({ error: "The file was rejected.", code: result.code }, STATUS[result.code]);

  try {
    const attachment = await createAttachment({ userId, mime: result.mime, size: result.size, dataUri: result.dataUri });
    return jsonResponse({ attachment });
  } catch (error) {
    console.error("[POST /api/assistant/attachment]", error instanceof Error ? error.message : "failed");
    return jsonResponse({ error: "The file could not be stored.", code: "failed" }, 500);
  }
}
