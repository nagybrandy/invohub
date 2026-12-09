// app/api/assistant/form+api.ts
// Submit of an assistant form card (spec 2026-12-07 §2.5). Deterministic: no
// model call, creates a DRAFT only (invoice form) or prepares the confirm card (partner and receipt forms), idempotent on formId. Same gates as chat:
// session -> kill switch/allow-list (404) -> the chat's per-account limiter ->
// body validation. All checks that matter (ownership, validation, idempotency)
// live in lib/assistant/form-submit.ts.
import { aiConsentPersonId, aiConsentRequiredResponse, hasAiConsent } from "@/lib/assistant/consent";
import { checkRateLimitShared } from "@/lib/api/rate-limit-shared";
import { jsonResponse, requireSession, unauthorizedResponse } from "@/lib/api/session";
import { assistantRateLimitPerMinute, isAssistantEnabledFor } from "@/lib/assistant/config";
import { submitAssistantForm } from "@/lib/assistant/form-submit";

const MAX_BODY_BYTES = 64 * 1024;

type SessionLike = { user: { id: string; email?: string | null; role?: string | null }; scope?: { actorId?: string } };

export async function POST(request: Request) {
  const session = (await requireSession(request)) as SessionLike | null;
  if (!session) return unauthorizedResponse();
  const userId = session.user.id;
  const actorId = session.scope?.actorId;
  const role = session.user.role ?? undefined;
  if (!isAssistantEnabledFor({ accountId: userId, actorId, email: session.user.email ?? undefined })) {
    return jsonResponse({ error: "Not found" }, 404);
  }

  // App Store 5.1.2(i): nothing reaches the AI provider before the person agreed.
  if (!(await hasAiConsent(aiConsentPersonId(session)))) return aiConsentRequiredResponse();

  const limit = await checkRateLimitShared(`assistant:${userId}`, assistantRateLimitPerMinute(), 60_000);
  if (!limit.allowed) {
    return Response.json(
      { error: "Too many requests. Try again shortly.", code: "rate_limited" },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } },
    );
  }

  // Cap the body before parsing: declared length first, then the real text.
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > MAX_BODY_BYTES) return jsonResponse({ error: "Request too large.", code: "too_large" }, 413);
  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) return jsonResponse({ error: "Request too large.", code: "too_large" }, 413);

  let body: { conversationId?: unknown; formId?: unknown; values?: unknown };
  try {
    body = JSON.parse(raw);
  } catch {
    return jsonResponse({ error: "Invalid JSON body.", code: "invalid_body" }, 400);
  }
  // Only these three fields are read: a userId (or anything else) in the body is ignored.
  const idOk = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= 100;
  if (!idOk(body.conversationId) || !idOk(body.formId)) {
    return jsonResponse({ error: "conversationId and formId are required.", code: "invalid_body" }, 400);
  }

  try {
    const result = await submitAssistantForm({ userId, actorId, role, conversationId: body.conversationId, formId: body.formId, values: body.values });
    if (result.ok) {
      return jsonResponse({ conversationId: body.conversationId, notice: result.notice, cards: result.cards, duplicate: result.duplicate, ...("noticeName" in result && result.noticeName ? { noticeName: result.noticeName } : {}) });
    }
    if (result.code === "invalid") return jsonResponse({ error: "The form has errors.", code: "invalid", errors: result.errors }, 422);
    if (result.code === "in_progress") return jsonResponse({ error: "This form is already being submitted.", code: "in_progress" }, 409);
    return jsonResponse({ error: "Not found" }, 404);
  } catch (error) {
    console.error("[POST /api/assistant/form]", error instanceof Error ? error.message : "error");
    return jsonResponse({ error: "The draft could not be saved.", code: "internal" }, 500);
  }
}
