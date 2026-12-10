// app/api/assistant/conversations+api.ts
// GET -> the signed-in person's saved assistant chats (title + time), newest first.
// Scope is the session account AND actor; nothing in the request selects either.
// Off means off: 404, like the chat route.
import { jsonResponse, requireSession, unauthorizedResponse } from "@/lib/api/session";
import { isAssistantEnabledFor } from "@/lib/assistant/config";
import { listConversations } from "@/lib/assistant/store";

type SessionLike = { user: { id: string; email?: string | null }; scope?: { actorId?: string } };

export async function GET(request: Request) {
  const session = (await requireSession(request)) as SessionLike | null;
  if (!session) return unauthorizedResponse();
  const actorId = session.scope?.actorId;
  if (!isAssistantEnabledFor({ accountId: session.user.id, actorId, email: session.user.email ?? undefined })) {
    return jsonResponse({ error: "Not found" }, 404);
  }
  try {
    const rows = await listConversations(session.user.id, actorId);
    return jsonResponse({
      conversations: rows.map((r) => ({ id: r.id, title: r.title, updatedAt: r.updatedAt.toISOString() })),
    });
  } catch (error) {
    console.error("[GET /api/assistant/conversations]", error);
    return jsonResponse({ error: "The assistant is unavailable right now.", code: "assistant_unavailable" }, 502);
  }
}
