// app/api/assistant/conversations/[id]+api.ts
// One saved chat: GET messages, PATCH { title } rename, DELETE hard delete.
// A foreign, missing or expired id and a flag that is off all answer the same 404.
import { checkRateLimitShared } from "@/lib/api/rate-limit-shared";
import { resolveIdParam } from "@/lib/api/resolve-id-param";
import { jsonResponse, requireSession, unauthorizedResponse } from "@/lib/api/session";
import { assistantRateLimitPerMinute, isAssistantEnabledFor } from "@/lib/assistant/config";
import { redactSecrets } from "@/lib/assistant/secret-guard";
import { deleteConversation, getConversation, renameConversation } from "@/lib/assistant/store";

type SessionLike = { user: { id: string; email?: string | null }; scope?: { actorId?: string } };
type Params = { id?: string };

const TITLE_MAX = 80;
const notFound = () => jsonResponse({ error: "Not found" }, 404);

async function gate(request: Request) {
  const session = (await requireSession(request)) as SessionLike | null;
  if (!session) return { response: unauthorizedResponse() } as const;
  const actorId = session.scope?.actorId;
  if (!isAssistantEnabledFor({ accountId: session.user.id, actorId, email: session.user.email ?? undefined })) {
    return { response: notFound() } as const;
  }
  return { userId: session.user.id, actorId } as const;
}

export async function GET(request: Request, params?: Params | Promise<Params>) {
  const g = await gate(request);
  if ("response" in g) return g.response;
  const id = await resolveIdParam(request, params);
  try {
    const conversation = await getConversation(id, g.userId, g.actorId);
    if (!conversation) return notFound();
    return jsonResponse({
      conversation: {
        id: conversation.id,
        title: conversation.title,
        pending: conversation.pending,
        messages: conversation.messages.map((m) => ({ ...m, createdAt: m.createdAt.toISOString() })),
      },
    });
  } catch (error) {
    console.error("[GET /api/assistant/conversations/:id]", error);
    return jsonResponse({ error: "The assistant is unavailable right now.", code: "assistant_unavailable" }, 502);
  }
}

export async function PATCH(request: Request, params?: Params | Promise<Params>) {
  const g = await gate(request);
  if ("response" in g) return g.response;
  const limit = await checkRateLimitShared(`assistant:${g.userId}`, assistantRateLimitPerMinute(), 60_000);
  if (!limit.allowed) {
    return Response.json({ error: "Too many requests.", code: "rate_limited" }, { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } });
  }
  let body: { title?: unknown };
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: "Invalid JSON body.", code: "invalid_body" }, 400);
  }
  // Rename input is user content too: redact before it is stored.
  const title = typeof body.title === "string" ? redactSecrets(body.title).trim() : "";
  if (title === "" || title.length > TITLE_MAX) {
    return jsonResponse({ error: "Title must be 1-80 characters.", code: "invalid_title" }, 400);
  }
  const id = await resolveIdParam(request, params);
  try {
    const ok = await renameConversation(id, g.userId, g.actorId, title);
    return ok ? jsonResponse({ renamed: true, title }) : notFound();
  } catch (error) {
    console.error("[PATCH /api/assistant/conversations/:id]", error);
    return jsonResponse({ error: "The assistant is unavailable right now.", code: "assistant_unavailable" }, 502);
  }
}

export async function DELETE(request: Request, params?: Params | Promise<Params>) {
  const g = await gate(request);
  if ("response" in g) return g.response;
  const limit = await checkRateLimitShared(`assistant:${g.userId}`, assistantRateLimitPerMinute(), 60_000);
  if (!limit.allowed) {
    return Response.json({ error: "Too many requests.", code: "rate_limited" }, { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } });
  }
  const id = await resolveIdParam(request, params);
  try {
    const ok = await deleteConversation(id, g.userId, g.actorId);
    return ok ? jsonResponse({ deleted: true }) : notFound();
  } catch (error) {
    console.error("[DELETE /api/assistant/conversations/:id]", error);
    return jsonResponse({ error: "The assistant is unavailable right now.", code: "assistant_unavailable" }, 502);
  }
}
