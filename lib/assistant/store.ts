// lib/assistant/store.ts
// Persistence for the assistant: conversations, messages, the audit log and the
// daily token tally. Every read is scoped by `userId` (the active billing
// account), so one account can never load another's conversation.
import { track } from "@/lib/analytics/track";
import { and, asc, count, desc, eq, gt, gte, isNull, lt, ne, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { assistantAction, assistantAttachment, assistantConversation, assistantMessage, assistantPendingAction, assistantUsage } from "@/db/schema";
import type { ChatMessage } from "@/lib/assistant/openai-client";
import type { ActionLogEntry } from "@/lib/assistant/run";
import { createId } from "@/lib/id";
import { budapestMonthRange } from "@/lib/billing/month";

/**
 * Chats are kept until the user deletes them (owner decision 2026-12-05: "el legyenek mentve"):
 * no automatic expiry, `expiresAt` stays null. Deleting is a hard delete of the messages.
 * The audit log keeps metadata only (no input/result text) for this many days.
 * TODO(lawyer): confirm the audit-log period and the privacy-notice wording.
 */
export const AUDIT_LOG_RETENTION_DAYS = 90;
const MAX_HISTORY_MESSAGES = 30;

export async function createConversation(userId: string, actorId?: string, title?: string): Promise<string> {
  const id = createId();
  await db.insert(assistantConversation).values({
    id,
    userId,
    actorId: actorId ?? null,
    title: title?.slice(0, 80) ?? null,
    titleSource: "auto",
    expiresAt: null,
  });
  return id;
}

/**
 * Prior turns as plain user/assistant text, or null when the conversation does
 * not exist or is not this account's. Stored tool traffic is deliberately NOT
 * replayed to the model: each turn re-reads fresh data through the tools.
 */
export async function loadHistory(conversationId: string, userId: string, actorId?: string): Promise<ChatMessage[] | null> {
  const [conversation] = await db
    .select({ id: assistantConversation.id })
    .from(assistantConversation)
    .where(ownedBy(conversationId, userId, actorId))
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

/**
 * The newest `limit` USER rows of a conversation, newest first (role and content only).
 * Used to count auto-continue events since the last typed message without the
 * tool-traffic-diluted history window.
 */
export async function recentUserMessages(conversationId: string, limit: number): Promise<ChatMessage[]> {
  const rows = await db
    .select({ content: assistantMessage.content })
    .from(assistantMessage)
    .where(and(eq(assistantMessage.conversationId, conversationId), eq(assistantMessage.role, "user")))
    .orderBy(desc(assistantMessage.createdAt))
    .limit(limit);
  return rows.reverse().map((r) => ({ role: "user" as const, content: r.content }));
}

export async function appendMessages(
  conversationId: string,
  messages: ChatMessage[],
  usage?: { promptTokens: number; completionTokens: number },
  /** What the client redraws for the turn's final assistant message (cards, tools trail, FAQ sources). */
  ui?: Record<string, unknown> | null,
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
      ui: ui && i === lastAssistant ? ui : null,
      // Distinct, ordered timestamps so history keeps the order of the turn.
      createdAt: new Date(base + i),
    })),
  );
  await db
    .update(assistantConversation)
    .set({ updatedAt: new Date() })
    .where(eq(assistantConversation.id, conversationId));
}

/** A claim with no result older than this is considered abandoned (the request died) and may be re-claimed. */
export const FORM_CLAIM_STALE_MS = 2 * 60 * 1000;

/**
 * Idempotency claim for a form submission: inserts the submission's user message
 * under a primary key derived from the form id. Returns false when that key
 * already exists (the form was already submitted, or a parallel submit won).
 * An UNFINISHED claim (no invoiceId recorded) older than FORM_CLAIM_STALE_MS is
 * deleted first, so a request that died mid-way does not block the form forever.
 */
export async function claimFormSubmission(args: {
  conversationId: string;
  formId: string;
  content: string;
  ui: Record<string, unknown>;
  now?: Date;
}): Promise<boolean> {
  const id = `formsub-${args.formId}`;
  const now = args.now ?? new Date();
  await db
    .delete(assistantMessage)
    .where(
      and(
        eq(assistantMessage.id, id),
        lt(assistantMessage.createdAt, new Date(now.getTime() - FORM_CLAIM_STALE_MS)),
        sql`coalesce(${assistantMessage.ui} -> 'formSubmit' ->> 'invoiceId', ${assistantMessage.ui} -> 'formSubmit' ->> 'resultRef') is null`,
      ),
    );
  const rows = await db
    .insert(assistantMessage)
    .values({ id, conversationId: args.conversationId, role: "user", content: args.content, ui: args.ui, createdAt: now })
    .onConflictDoNothing()
    .returning({ id: assistantMessage.id });
  return rows.length > 0;
}

/**
 * Undoes a claim when the draft could not be created, so the form can be submitted again.
 * A COMPLETED claim (invoiceId recorded, e.g. by a parallel re-claim that won) is never released.
 */
export async function releaseFormSubmission(formId: string): Promise<void> {
  await db
    .delete(assistantMessage)
    .where(and(eq(assistantMessage.id, `formsub-${formId}`), sql`coalesce(${assistantMessage.ui} -> 'formSubmit' ->> 'invoiceId', ${assistantMessage.ui} -> 'formSubmit' ->> 'resultRef') is null`));
}

/**
 * Records the outcome on the claim: a finished submit stays recognisable even if the result message failed.
 * `invoiceId` for the invoice form (the draft id), `resultRef` for the partner form (a pending action id or "exists").
 */
export async function completeFormSubmission(formId: string, ref: string, key: "invoiceId" | "resultRef" = "invoiceId"): Promise<void> {
  const set =
    key === "resultRef"
      ? sql`jsonb_set(${assistantMessage.ui}, '{formSubmit,resultRef}', to_jsonb(${ref}::text))`
      : sql`jsonb_set(${assistantMessage.ui}, '{formSubmit,invoiceId}', to_jsonb(${ref}::text))`;
  await db
    .update(assistantMessage)
    .set({ ui: set })
    .where(eq(assistantMessage.id, `formsub-${formId}`));
}

/**
 * Deletes a COMPLETED claim so the form can be prepared again (its confirm card expired). Only the claim
 * that still carries `resultRef` goes: a newer claim of a parallel re-submit (another ref, or none) stays.
 */
export async function reopenFormSubmission(formId: string, resultRef: string): Promise<void> {
  await db
    .delete(assistantMessage)
    .where(and(eq(assistantMessage.id, `formsub-${formId}`), sql`${assistantMessage.ui} -> 'formSubmit' ->> 'resultRef' = ${resultRef}`));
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
  }  await track(
    "assistant_tool_call",
    { userId: entry.userId, actorId: entry.actorId ?? null },
    { level: entry.level, outcome: entry.outcome } as never,
  );
}

/** Prompt + completion tokens this account has used since 00:00 UTC (from the ledger, which survives chat deletes). */
export async function tokensUsedToday(userId: string, now: Date = new Date()): Promise<number> {
  const startOfDay = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const [row] = await db
    .select({ total: sql<number>`coalesce(sum(${assistantUsage.tokens}), 0)` })
    .from(assistantUsage)
    .where(and(eq(assistantUsage.userId, userId), gte(assistantUsage.createdAt, startOfDay)));
  return Number(row?.total ?? 0);
}

/** One ledger row per turn. Never touched by deleteConversation. */
export async function recordUsage(
  userId: string,
  usage: { promptTokens: number; completionTokens: number },
  kind: "message" | "event" = "message",
): Promise<void> {
  const tokens = usage.promptTokens + usage.completionTokens;
  if (tokens <= 0) return;
  await db.insert(assistantUsage).values({ id: createId(), userId, tokens, kind });
}

/**
 * Typed AI messages of the account this Budapest calendar month, for the
 * plan's monthly limit. Read from the usage ledger, so deleting a chat cannot
 * reset it; automatic continues ("event") are not counted.
 */
export async function countAiMessagesThisMonth(userId: string, now: Date = new Date()): Promise<number> {
  const { start, end } = budapestMonthRange(now);
  const [row] = await db
    .select({ n: count() })
    .from(assistantUsage)
    .where(
      and(
        eq(assistantUsage.userId, userId),
        gte(assistantUsage.createdAt, start),
        lt(assistantUsage.createdAt, end),
        or(isNull(assistantUsage.kind), ne(assistantUsage.kind, "event")),
      ),
    );
  return Number(row?.n ?? 0);
}

// ---------------------------------------------------------------------------
// Saved chats (list / reopen / rename / delete). Every query carries the
// account (`userId` from the session) AND the actor: a person working in
// someone else's billing account sees only their own chats, and the owner
// does not see theirs. A foreign, expired or missing id looks the same: null/false.
// ---------------------------------------------------------------------------

function actorFilter(actorId: string | undefined) {
  return actorId ? eq(assistantConversation.actorId, actorId) : isNull(assistantConversation.actorId);
}

function ownedBy(id: string, userId: string, actorId: string | undefined) {
  return and(
    eq(assistantConversation.id, id),
    eq(assistantConversation.userId, userId),
    actorFilter(actorId),
    // Legacy rows may still carry an expiry date; new chats have none.
    or(isNull(assistantConversation.expiresAt), gt(assistantConversation.expiresAt, new Date())),
  );
}

export type ConversationSummary = { id: string; title: string | null; updatedAt: Date };

export async function listConversations(
  userId: string,
  actorId: string | undefined,
  options: { limit?: number } = {},
): Promise<ConversationSummary[]> {
  return db
    .select({ id: assistantConversation.id, title: assistantConversation.title, updatedAt: assistantConversation.updatedAt })
    .from(assistantConversation)
    .where(
      and(
        eq(assistantConversation.userId, userId),
        actorFilter(actorId),
        or(isNull(assistantConversation.expiresAt), gt(assistantConversation.expiresAt, new Date())),
      ),
    )
    .orderBy(desc(assistantConversation.updatedAt))
    .limit(options.limit ?? 200);
}

export type PendingState = "pending" | "confirmed" | "cancelled" | "expired";

export type StoredMessage = { role: "user" | "assistant"; content: string; ui: Record<string, unknown> | null; createdAt: Date };

export async function getConversation(
  id: string,
  userId: string,
  actorId: string | undefined,
): Promise<{ id: string; title: string | null; messages: StoredMessage[]; pending: Record<string, PendingState> } | null> {
  const [conversation] = await db
    .select({ id: assistantConversation.id, title: assistantConversation.title })
    .from(assistantConversation)
    .where(ownedBy(id, userId, actorId))
    .limit(1);
  if (!conversation) return null;
  const rows = await db
    .select({ role: assistantMessage.role, content: assistantMessage.content, ui: assistantMessage.ui, createdAt: assistantMessage.createdAt })
    .from(assistantMessage)
    .where(eq(assistantMessage.conversationId, id))
    .orderBy(asc(assistantMessage.createdAt));
  const messages = rows
    .filter((r) => (r.role === "user" || r.role === "assistant") && (r.content.trim() !== "" || r.ui))
    .map((r) => ({ role: r.role as "user" | "assistant", content: r.content, ui: (r.ui as Record<string, unknown> | null) ?? null, createdAt: r.createdAt }));
  // Status of the confirm cards in this chat, so a reopened chat never shows live buttons for an
  // action that was already resolved or has timed out.
  const pendingRows = await db
    .select({ id: assistantPendingAction.id, status: assistantPendingAction.status, expiresAt: assistantPendingAction.expiresAt })
    .from(assistantPendingAction)
    .where(and(eq(assistantPendingAction.conversationId, id), eq(assistantPendingAction.userId, userId)));
  const now = Date.now();
  const pending: Record<string, PendingState> = {};
  for (const p of pendingRows) {
    // "continued" is an executed action that the assistant has already followed up on.
    pending[p.id] = p.status === "pending" ? (p.expiresAt.getTime() <= now ? "expired" : "pending") : p.status === "continued" ? "confirmed" : (p.status as PendingState);
  }
  return { id: conversation.id, title: conversation.title, messages, pending };
}

export async function renameConversation(
  id: string,
  userId: string,
  actorId: string | undefined,
  title: string,
): Promise<boolean> {
  const updated = await db
    .update(assistantConversation)
    .set({ title: title.trim(), titleSource: "user" })
    .where(ownedBy(id, userId, actorId))
    .returning({ id: assistantConversation.id });
  return updated.length > 0;
}

/**
 * Hard delete. Messages and pending actions go by cascade; staged attachments
 * are deleted explicitly. The audit log (assistant_action) keeps its rows with
 * metadata only: input/result text is nulled and conversation_id is cleared by
 * the FK. The Neon HTTP driver has no interactive transactions, so the steps
 * run in an order that is safe to retry.
 */
export async function deleteConversation(id: string, userId: string, actorId: string | undefined): Promise<boolean> {
  const [owned] = await db
    .select({ id: assistantConversation.id })
    .from(assistantConversation)
    .where(ownedBy(id, userId, actorId))
    .limit(1);
  if (!owned) return false;
  await db.update(assistantAction).set({ input: null, result: null }).where(eq(assistantAction.conversationId, id));
  await db.delete(assistantAttachment).where(and(eq(assistantAttachment.conversationId, id), eq(assistantAttachment.userId, userId)));
  await db.delete(assistantConversation).where(and(eq(assistantConversation.id, id), eq(assistantConversation.userId, userId)));
  return true;
}

/** Audit rows are metadata only and live AUDIT_LOG_RETENTION_DAYS. Not scheduled yet. TODO(lawyer): confirm period. */
export async function purgeOldAuditLog(now: Date = new Date()): Promise<void> {
  const cutoff = new Date(now.getTime() - AUDIT_LOG_RETENTION_DAYS * 86_400_000);
  await db.delete(assistantAction).where(lt(assistantAction.createdAt, cutoff));
}
