// app/api/assistant/chat+api.ts
// AI assistant chat. Slices 1-2: read and draft tools, single JSON response (Expo API
// routes on Vercel make SSE impractical; streaming can follow in a later slice).
//   GET  -> { enabled } so the Főoldal knows whether to render the bar.
//   POST -> { message, conversationId? } -> { conversationId, reply, toolsUsed, cards }
// Gates, in order: session -> kill switch/allow-list -> per-account rate limit ->
// daily token budget -> input validation. The model never receives or supplies
// a user id: scope is session.user.id (the active billing account).
import { jsonResponse, requireSession, unauthorizedResponse } from "@/lib/api/session";
import { checkRateLimit } from "@/lib/api/rate-limit";
import {
  assistantDailyTokenBudget,
  assistantRateLimitPerMinute,
  isAssistantEnabledFor,
} from "@/lib/assistant/config";
import { runAssistant } from "@/lib/assistant/run";
import { appendMessages, createConversation, loadHistory, logAction, tokensUsedToday } from "@/lib/assistant/store";

const MAX_MESSAGE_CHARS = 4000;

type SessionLike = { user: { id: string; email?: string | null }; scope?: { actorId?: string } };

function whoOf(session: SessionLike) {
  return {
    accountId: session.user.id,
    actorId: session.scope?.actorId,
    email: session.user.email ?? undefined,
  };
}

export async function GET(request: Request) {
  const session = (await requireSession(request)) as SessionLike | null;
  if (!session) return unauthorizedResponse();
  return jsonResponse({ enabled: isAssistantEnabledFor(whoOf(session)) });
}

export async function POST(request: Request) {
  const session = (await requireSession(request)) as SessionLike | null;
  if (!session) return unauthorizedResponse();

  // Off means off: indistinguishable from a route that does not exist.
  if (!isAssistantEnabledFor(whoOf(session))) return jsonResponse({ error: "Not found" }, 404);

  const userId = session.user.id;
  const actorId = session.scope?.actorId;

  const limit = checkRateLimit(`assistant:${userId}`, assistantRateLimitPerMinute(), 60_000);
  if (!limit.allowed) {
    return Response.json(
      { error: "Too many requests. Try again shortly.", code: "rate_limited" },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } },
    );
  }

  let body: { message?: unknown; conversationId?: unknown };
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: "Invalid JSON body.", code: "invalid_body" }, 400);
  }
  // Only `message` and `conversationId` are read; anything else (e.g. a userId) is ignored.
  const message = typeof body.message === "string" ? body.message.trim() : "";
  if (!message || message.length > MAX_MESSAGE_CHARS) {
    return jsonResponse({ error: "Message is empty or too long.", code: "invalid_message" }, 400);
  }
  const requestedConversation = typeof body.conversationId === "string" ? body.conversationId : undefined;

  try {
    if ((await tokensUsedToday(userId)) >= assistantDailyTokenBudget()) {
      return jsonResponse({ error: "Daily assistant budget reached.", code: "token_budget" }, 429);
    }

    let history: Awaited<ReturnType<typeof loadHistory>> = [];
    if (requestedConversation) {
      history = await loadHistory(requestedConversation, userId);
      if (history === null) return jsonResponse({ error: "Conversation not found." }, 404);
    }
    const conversationId = requestedConversation ?? (await createConversation(userId, actorId));

    const result = await runAssistant({
      history: history ?? [],
      userMessage: message,
      ctx: { userId, actorId },
      conversationId,
    }, { logAction });

    try {
      await appendMessages(conversationId, result.newMessages, result.usage);
    } catch (error) {
      console.error("[POST /api/assistant/chat] persist failed", error);
    }

    return jsonResponse({
      conversationId,
      reply: result.reply,
      toolsUsed: result.toolsUsed,
      cards: result.cards,
      truncated: result.truncated,
    });
  } catch (error) {
    console.error("[POST /api/assistant/chat]", error);
    // Generic on purpose: provider errors can echo request content.
    return jsonResponse({ error: "The assistant is unavailable right now.", code: "assistant_unavailable" }, 502);
  }
}
