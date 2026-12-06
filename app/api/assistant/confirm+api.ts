// app/api/assistant/confirm+api.ts
// The ONLY way a prepared assistant action runs: the user's click on a confirm
// card. The model has no route here (it cannot call HTTP, and its tools only
// prepare). Gates: session -> kill switch/allow-list (404) -> per-account rate
// limit -> body validation. Ownership, expiry, single-use and the "changed
// since" hash check live in lib/assistant/confirm.ts; execution goes through
// the same services the UI uses, so NAV behaviour stays as configured
// (demo/test/production) and no new NAV path exists.
import { jsonResponse, requireSession, unauthorizedResponse } from "@/lib/api/session";
import { checkRateLimitShared } from "@/lib/api/rate-limit-shared";
import { isAssistantEnabledFor } from "@/lib/assistant/config";
import { cancelPendingAction, confirmPendingAction } from "@/lib/assistant/confirm";

type SessionLike = { user: { id: string; email?: string | null; role?: string | null }; scope?: { actorId?: string } };

const STATUS_BY_CODE: Record<string, number> = {
  not_found: 404,
  expired: 410,
  changed_since: 409,
  not_pending: 409,
  action_failed: 422,
};

export async function POST(request: Request) {
  const session = (await requireSession(request)) as SessionLike | null;
  if (!session) return unauthorizedResponse();

  const actorId = session.scope?.actorId;
  const userId = session.user.id;
  if (!isAssistantEnabledFor({ accountId: userId, actorId, email: session.user.email ?? undefined })) {
    return jsonResponse({ error: "Not found" }, 404);
  }

  const limit = await checkRateLimitShared(`assistant-confirm:${userId}`, 30, 60_000);
  if (!limit.allowed) {
    return Response.json(
      { error: "Too many requests.", code: "rate_limited" },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } },
    );
  }

  let body: { pendingId?: unknown; decision?: unknown };
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: "Invalid JSON body.", code: "invalid_body" }, 400);
  }
  // Only these two fields are read: a userId (or anything else) in the body is ignored.
  if (typeof body.pendingId !== "string" || !body.pendingId.trim()) {
    return jsonResponse({ error: "pendingId is required.", code: "invalid_body" }, 400);
  }
  if (body.decision !== undefined && body.decision !== "confirm" && body.decision !== "cancel") {
    return jsonResponse({ error: "Unknown decision.", code: "invalid_body" }, 400);
  }
  const pendingId = body.pendingId.trim();

  try {
    if (body.decision === "cancel") {
      const cancelled = await cancelPendingAction({ userId, pendingId });
      if (!cancelled.ok) return jsonResponse({ error: "Cannot cancel.", code: cancelled.code }, STATUS_BY_CODE[cancelled.code] ?? 409);
      return jsonResponse({ ok: true });
    }

    const outcome = await confirmPendingAction({ userId, actorId, role: session.user.role ?? undefined, pendingId });
    if (!outcome.ok) {
      return jsonResponse({ error: "Not executed.", code: outcome.code, reason: outcome.reason }, STATUS_BY_CODE[outcome.code] ?? 409);
    }
    return jsonResponse(outcome);
  } catch (error) {
    console.error("[POST /api/assistant/confirm]", error);
    return jsonResponse({ error: "The action could not be completed.", code: "internal" }, 500);
  }
}
