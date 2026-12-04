// lib/assistant/store.ts
// Persistence for the assistant: conversations, messages, the audit log and the
// daily token tally. Every read is scoped by `userId` (the active billing
// account), so one account can never load another's conversation.
import { and, desc, eq, gte, sql } from "drizzle-orm";
import { db } from "@/db";
import { assistantAction, assistantConversation, assistantMessage } from "@/db/schema";
import type { ChatMessage } from "@/lib/assistant/openai-client";
import type { ActionLogEntry } from "@/lib/assistant/run";
import { createId } from "@/lib/id";

/** Conversations stay 30 days as the user's own history (plan §3 — lawyer confirms the exact period). */
export const CONVERSATION_RETENTION_DAYS = 30;
const MAX_HISTORY_MESSAGES = 30;

export async function createConversation(userId: string, actorId?: string, title?: string): Promise<string> {
  const id = createId();
  const now = new Date();
  await db.insert(assistantConversation).values({
    id,
    userId,
    actorId: actorId ?? null,
    title: title?.slice(0, 80) ?? null,
    expiresAt: new Date(now.getTime() + CONVERSATION_RETENTION_DAYS * 86_400_000),
  });
  return id;
}

/**
 * Prior turns as plain user/assistant text, or null when the conversation does
 * not exist or is not this account's. Stored tool traffic is deliberately NOT
 * replayed to the model: each turn re-reads fresh data through the tools.
 */
export async function loadHistory(conversationId: string, userId: string): Promise<ChatMessage[] | null> {
  const [conversation] = await db
    .select({ id: assistantConversation.id })
    .from(assistantConversation)
    .where(and(eq(assistantConversation.id, conversationId), eq(assistantConversation.userId, userId)))
    .limit(1);
  if (!conversation) return null;

  const rows = await db
    .select({ role: assistantMessage.role, content: assistantMessage.content })
    .from(assistantMessage)
    .where(eq(assistantMessage.conversationId, conversationId))
    .orderBy(desc(assistantMessage.createdAt))
    .limit(MAX_HISTORY_MESSAGES);

  return rows
    .reverse()
    .filter((r) => (r.role === "user" || r.role === "assistant") && r.content.trim() !== "")
    .map((r) => ({ role: r.role as "user" | "assistant", content: r.content }));
}

export async function appendMessages(
  conversationId: string,
  messages: ChatMessage[],
  usage?: { promptTokens: number; completionTokens: number },
): Promise<void> {
  if (messages.length === 0) return;
  const base = Date.now();
  const lastAssistant = messages.map((m) => m.role).lastIndexOf("assistant");
  await db.insert(assistantMessage).values(
    messages.map((m, i) => ({
      id: createId(),
      conversationId,
      role: m.role,
      content: typeof m.content === "string" ? m.content : "",
      toolCalls: m.role === "assistant" && m.tool_calls ? m.tool_calls : null,
      // The turn's token usage is attached once, to its final assistant message.
      promptTokens: usage && i === lastAssistant ? usage.promptTokens : null,
      completionTokens: usage && i === lastAssistant ? usage.completionTokens : null,
      // Distinct, ordered timestamps so history keeps the order of the turn.
      createdAt: new Date(base + i),
    })),
  );
  await db
    .update(assistantConversation)
    .set({ updatedAt: new Date() })
    .where(eq(assistantConversation.id, conversationId));
}

export async function logAction(entry: ActionLogEntry): Promise<void> {
  try {
    await db.insert(assistantAction).values({
      id: createId(),
      conversationId: entry.conversationId ?? null,
      userId: entry.userId,
      actorId: entry.actorId ?? null,
      tool: entry.tool,
      level: entry.level,
      input: (entry.input ?? null) as never,
      outcome: entry.outcome,
      result: (entry.result ?? null) as never,
      pendingActionId: entry.pendingActionId ?? null,
    });
  } catch (error) {
    // Auditing must not break a read-only answer, but a failure must be loud.
    console.error("[assistant audit log]", error);
  }
}

/** Prompt + completion tokens this account has used since 00:00 UTC. */
export async function tokensUsedToday(userId: string, now: Date = new Date()): Promise<number> {
  const startOfDay = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const [row] = await db
    .select({
      total: sql<number>`coalesce(sum(coalesce(${assistantMessage.promptTokens}, 0) + coalesce(${assistantMessage.completionTokens}, 0)), 0)`,
    })
    .from(assistantMessage)
    .innerJoin(assistantConversation, eq(assistantMessage.conversationId, assistantConversation.id))
    .where(and(eq(assistantConversation.userId, userId), gte(assistantMessage.createdAt, startOfDay)));
  return Number(row?.total ?? 0);
}
