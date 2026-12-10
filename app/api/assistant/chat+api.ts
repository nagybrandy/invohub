// app/api/assistant/chat+api.ts
// AI assistant chat. Slices 1-2: read and draft tools, single JSON response (Expo API
// routes on Vercel make SSE impractical; streaming can follow in a later slice).
//   GET  -> { enabled, consented? } so the Főoldal knows whether to render the bar and
//           whether to ask for AI consent first (lib/assistant/consent.ts).
//   POST -> { message, conversationId? } -> { conversationId, reply, toolsUsed, cards, sources, disclaimer?, notice?, title? }
//   POST -> { conversationId, event: { type: "confirmResult", pendingId } } -> same shape (auto-continue
//           after a confirm card, spec §2.8). Client text is ignored: the model-visible line is composed
//           from the stored pending-action row. Not executed / forged / already continued -> 409;
//           more than 3 in a row -> 409.
// Gates, in order: session -> kill switch/allow-list -> per-account rate limit ->
// daily token budget -> input validation. The model never receives or supplies
// a user id: scope is session.user.id (the active billing account).
import { aiConsentPersonId, aiConsentRequiredResponse, hasAiConsent } from "@/lib/assistant/consent";
import { jsonResponse, requireSession, unauthorizedResponse } from "@/lib/api/session";
import { checkRateLimitShared } from "@/lib/api/rate-limit-shared";
import {
  assistantDailyTokenBudget,
  assistantRateLimitPerMinute,
  isAssistantEnabledFor,
} from "@/lib/assistant/config";
import { getLiveAttachment } from "@/lib/assistant/attachments";
import { MAX_AUTO_CONTINUES, countTrailingEvents, resolveConfirmEvent } from "@/lib/assistant/confirm-event";
import { runAssistant, type RunAttachment } from "@/lib/assistant/run";
import { appendMessages, countAiMessagesThisMonth, createConversation, loadHistory, logAction, recentUserMessages, recordUsage, tokensUsedToday } from "@/lib/assistant/store";
import { assertQuotaAvailable } from "@/lib/billing/enforce";
import { PlanQuotaReachedError, planQuotaResponse } from "@/lib/billing/errors";
import { deriveConversationTitle } from "@/lib/assistant/title";

const MAX_MESSAGE_CHARS = 4000;

type SessionLike = { user: { id: string; email?: string | null; role?: string | null }; scope?: { actorId?: string } };

function whoOf(session: SessionLike) {
  return {
    accountId: session.user.id,
    actorId: session.scope?.actorId,
    email: session.user.email ?? undefined,
  };
}

/** Shared tail of a turn: usage ledger, persistence, response. */
async function finishTurn(
  userId: string,
  conversationId: string,
  result: Awaited<ReturnType<typeof runAssistant>>,
  title: string | undefined,
  kind: "message" | "event" = "message",
): Promise<Response> {
  try {
    // The budget ledger is separate from the messages: deleting a chat must not reset it.
    if (kind === "event") await recordUsage(userId, result.usage, "event");
    else await recordUsage(userId, result.usage);
  } catch (error) {
    console.error("[POST /api/assistant/chat] usage ledger failed", error);
  }

  try {
    // `ui` is what the client needs to redraw this answer after a reload: cards, tool trail,
    // FAQ sources, disclaimer. Nothing the user was not already shown; never replayed to the model.
    const ui = {
      ...(result.cards.length ? { cards: result.cards } : {}),
      ...(result.toolsUsed.length ? { toolsUsed: result.toolsUsed } : {}),
      ...(result.sources?.length ? { sources: result.sources } : {}),
      ...(result.disclaimer ? { disclaimer: result.disclaimer } : {}),
      ...(result.notice ? { notice: result.notice } : {}),
    };
    await appendMessages(conversationId, result.newMessages, result.usage, Object.keys(ui).length ? ui : null);
  } catch (error) {
    console.error("[POST /api/assistant/chat] persist failed", error);
  }

  return jsonResponse({
    conversationId,
    reply: result.reply,
    toolsUsed: result.toolsUsed,
    cards: result.cards,
    truncated: result.truncated,
    sources: result.sources ?? [],
    ...(result.disclaimer ? { disclaimer: result.disclaimer } : {}),
    ...(result.notice ? { notice: result.notice } : {}),
    ...(title ? { title } : {}),
  });
}

/**
 * Auto-continue after a confirm card. Only `conversationId` and `event` are read; any `message`
 * is ignored. The pending row must be this account's, in this conversation, and executed.
 */
async function continueAfterConfirm(
  body: { conversationId?: unknown; event?: unknown },
  userId: string,
  actorId: string | undefined,
  role: string | undefined,
): Promise<Response> {
  const event = body.event as { type?: unknown; pendingId?: unknown } | null;
  if (
    !event ||
    typeof event !== "object" ||
    event.type !== "confirmResult" ||
    typeof event.pendingId !== "string" ||
    !event.pendingId.trim() ||
    event.pendingId.length > 100 ||
    typeof body.conversationId !== "string" ||
    !body.conversationId
  ) {
    return jsonResponse({ error: "Invalid event.", code: "invalid_event" }, 400);
  }
  const conversationId = body.conversationId;
  const pendingId = event.pendingId.trim();

  try {
    const usedToday = await tokensUsedToday(userId);
    if (usedToday >= assistantDailyTokenBudget()) {
      return jsonResponse({ error: "Daily assistant budget reached.", code: "token_budget" }, 429);
    }
    const history = await loadHistory(conversationId, userId, actorId);
    if (history === null) return jsonResponse({ error: "Conversation not found." }, 404);
    // Counted on the user rows themselves: tool traffic must not push old events out of view.
    if (countTrailingEvents(await recentUserMessages(conversationId, MAX_AUTO_CONTINUES + 1)) >= MAX_AUTO_CONTINUES) {
      return jsonResponse({ error: "Waiting for the user.", code: "auto_continue_limit" }, 409);
    }
    const resolved = await resolveConfirmEvent({ userId, conversationId, pendingId });
    if (!resolved.ok) return jsonResponse({ error: "The action was not executed.", code: resolved.code }, 409);

    const result = await runAssistant({
      history,
      userMessage: resolved.line,
      event: true,
      ctx: { userId, actorId, role },
      conversationId,
      tokenBudget: assistantDailyTokenBudget() - usedToday,
    }, { logAction });
    return await finishTurn(userId, conversationId, result, undefined, "event");
  } catch (error) {
    console.error("[POST /api/assistant/chat event]", error);
    return jsonResponse({ error: "The assistant is unavailable right now.", code: "assistant_unavailable" }, 502);
  }
}

export async function GET(request: Request) {
  const session = (await requireSession(request)) as SessionLike | null;
  if (!session) return unauthorizedResponse();
  const enabled = isAssistantEnabledFor(whoOf(session));
  if (!enabled) return jsonResponse({ enabled });
  return jsonResponse({ enabled, consented: await hasAiConsent(aiConsentPersonId(session)) });
}

export async function POST(request: Request) {
  const session = (await requireSession(request)) as SessionLike | null;
  if (!session) return unauthorizedResponse();

  // Off means off: indistinguishable from a route that does not exist.
  if (!isAssistantEnabledFor(whoOf(session))) return jsonResponse({ error: "Not found" }, 404);

  // App Store 5.1.2(i): nothing reaches the AI provider before the person agreed.
  if (!(await hasAiConsent(aiConsentPersonId(session)))) return aiConsentRequiredResponse();

  const userId = session.user.id;
  const actorId = session.scope?.actorId;

  const limit = await checkRateLimitShared(`assistant:${userId}`, assistantRateLimitPerMinute(), 60_000);
  if (!limit.allowed) {
    return Response.json(
      { error: "Too many requests. Try again shortly.", code: "rate_limited" },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } },
    );
  }

  let body: { message?: unknown; conversationId?: unknown; attachmentIds?: unknown; event?: unknown };
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: "Invalid JSON body.", code: "invalid_body" }, 400);
  }
  if (body.event !== undefined) return continueAfterConfirm(body, userId, actorId, session.user.role ?? undefined);
  // Only `message` and `conversationId` are read; anything else (e.g. a userId) is ignored.
  const message = typeof body.message === "string" ? body.message.trim() : "";
  if (!message || message.length > MAX_MESSAGE_CHARS) {
    return jsonResponse({ error: "Message is empty or too long.", code: "invalid_message" }, 400);
  }
  const requestedConversation = typeof body.conversationId === "string" ? body.conversationId : undefined;

  // At most one staged upload per message, each verified against THIS account.
  let attachmentIds: string[] = [];
  if (body.attachmentIds !== undefined) {
    if (
      !Array.isArray(body.attachmentIds) ||
      body.attachmentIds.length > 1 ||
      !body.attachmentIds.every((id) => typeof id === "string" && id.length > 0 && id.length <= 100)
    ) {
      return jsonResponse({ error: "Invalid attachment.", code: "invalid_attachment" }, 400);
    }
    attachmentIds = body.attachmentIds as string[];
  }

  // The plan's monthly AI messages (typed turns only; automatic continues are free).
  try {
    await assertQuotaAvailable(userId, "aiMessages", () => countAiMessagesThisMonth(userId));
  } catch (error) {
    if (error instanceof PlanQuotaReachedError) return planQuotaResponse(error);
    throw error;
  }

  try {
    const usedToday = await tokensUsedToday(userId);
    if (usedToday >= assistantDailyTokenBudget()) {
      return jsonResponse({ error: "Daily assistant budget reached.", code: "token_budget" }, 429);
    }

    // Missing, expired, consumed and foreign ids are indistinguishable.
    const attachments: RunAttachment[] = [];
    for (const id of attachmentIds) {
      const row = await getLiveAttachment(id, userId);
      if (!row) return jsonResponse({ error: "Invalid attachment.", code: "invalid_attachment" }, 400);
      attachments.push({ id: row.id, mime: row.mime, size: row.size });
    }

    let history: Awaited<ReturnType<typeof loadHistory>> = [];
    if (requestedConversation) {
      history = await loadHistory(requestedConversation, userId, actorId);
      if (history === null) return jsonResponse({ error: "Conversation not found." }, 404);
    }
    // The first message names the chat (deterministic, no model call; secrets redacted). A choice's
    // id-bearing text never reaches here as a title because the client sends the same text it shows.
    const title = requestedConversation ? undefined : (deriveConversationTitle(message) ?? undefined);
    const conversationId = requestedConversation ?? (await createConversation(userId, actorId, title));

    const result = await runAssistant({
      history: history ?? [],
      userMessage: message,
      ctx: { userId, actorId, role: session.user.role ?? undefined },
      conversationId,
      attachments,
      tokenBudget: assistantDailyTokenBudget() - usedToday,
    }, { logAction });

    return await finishTurn(userId, conversationId, result, title);
  } catch (error) {
    console.error("[POST /api/assistant/chat]", error);
    // Generic on purpose: provider errors can echo request content.
    return jsonResponse({ error: "The assistant is unavailable right now.", code: "assistant_unavailable" }, 502);
  }
}
