// lib/assistant/confirm-event.ts
// Auto-continue after a confirm card (spec §2.8). After the user's click ran a
// prepared action, the client asks the chat route to continue with
// `{ event: { type: "confirmResult", pendingId } }`. The model-visible
// user-role line is composed HERE from the stored pending-action row and its
// audit result, never from client text, so nobody can type "[event] done" to
// make the model believe an action ran: typed lines starting with [event] are
// neutralized before they reach the model or storage.
import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { assistantAction } from "@/db/schema";
import type { ChatMessage } from "@/lib/assistant/openai-client";
import { getPendingAction, type PendingRow } from "@/lib/assistant/pending";

export { EVENT_PREFIX, MAX_AUTO_CONTINUES, isEventLine } from "@/lib/assistant/event-line";
import { EVENT_PREFIX, isEventLine } from "@/lib/assistant/event-line";

const SUMMARY_MAX = 200;
/** Only these commit-summary keys reach the model; values must be numbers, booleans, null or short tokens. */
const SUMMARY_KEYS = [
  "invoiceNumber",
  "receiptNumber",
  "status",
  "nav",
  "paidAmount",
  "totalAmount",
  "currency",
  "partnerId",
  "changed",
  "logoSaved",
  "modeChanged",
  "removed",
] as const;
const TOKEN = /^[A-Za-z0-9_\-/.]{1,40}$/;

/** Typed text: any line that would read as a server event gets a visible marker instead. */
export function neutralizeEventLines(text: string): string {
  return text.replace(/^(\s*)\[event\]/gim, "$1(typed) [evt]");
}

/** Events since the last user message that was not an event. */
export function countTrailingEvents(history: ChatMessage[]): number {
  let count = 0;
  for (let i = history.length - 1; i >= 0; i--) {
    const m = history[i];
    if (m.role !== "user") continue;
    if (!isEventLine(m.content)) break;
    count += 1;
  }
  return count;
}

export function boundedSummary(result: unknown): string {
  if (!result || typeof result !== "object" || Array.isArray(result)) return "";
  const parts: string[] = [];
  for (const key of SUMMARY_KEYS) {
    const value = (result as Record<string, unknown>)[key];
    if (value === undefined) continue;
    if (value === null || typeof value === "boolean" || (typeof value === "number" && Number.isFinite(value))) {
      parts.push(`${key}=${String(value)}`);
    } else if (typeof value === "string" && TOKEN.test(value)) {
      parts.push(`${key}=${value}`);
    }
  }
  let out = "";
  for (const part of parts) {
    const next = out ? `${out} ${part}` : part;
    if (next.length > SUMMARY_MAX) break;
    out = next;
  }
  return out;
}

function refTag(pendingId: string): string {
  return `(ref ${pendingId})`;
}

export function composeConfirmEventLine(tool: string, result: unknown, pendingId?: string): string {
  const summary = boundedSummary(result);
  const safeTool = TOKEN.test(tool) ? tool : "action";
  const ref = pendingId && TOKEN.test(pendingId) ? ` ${refTag(pendingId)}` : "";
  return `${EVENT_PREFIX}The user pressed the button on the ${safeTool} card. Result: done.${summary ? ` ${summary}` : ""}${ref}`;
}

/** One auto-continue per executed action: true when this pending id already produced an event line. */
export function alreadyContinued(history: ChatMessage[], pendingId: string): boolean {
  const tag = refTag(pendingId);
  return history.some((m) => m.role === "user" && isEventLine(m.content) && typeof m.content === "string" && m.content.endsWith(tag));
}

export type ConfirmEventDeps = {
  getPending: (id: string, userId: string) => Promise<PendingRow | null>;
  /** The audit row's result for this executed action (scoped to the account). */
  getResult: (pendingId: string, userId: string) => Promise<unknown>;
};

async function getConfirmedResult(pendingId: string, userId: string): Promise<unknown> {
  const [row] = await db
    .select({ result: assistantAction.result })
    .from(assistantAction)
    .where(and(eq(assistantAction.pendingActionId, pendingId), eq(assistantAction.userId, userId), eq(assistantAction.outcome, "ok")))
    .orderBy(desc(assistantAction.createdAt))
    .limit(1);
  return row?.result ?? null;
}

const defaultDeps: ConfirmEventDeps = { getPending: getPendingAction, getResult: getConfirmedResult };

/**
 * The pending action must be this account's, belong to this conversation and
 * have been executed ("confirmed"). Anything else (missing, foreign, other
 * conversation, pending, cancelled, failed, expired) is `not_executed`.
 */
export async function resolveConfirmEvent(
  args: { userId: string; conversationId: string; pendingId: string },
  deps: ConfirmEventDeps = defaultDeps,
): Promise<{ ok: true; line: string } | { ok: false; code: "not_executed" }> {
  const row = await deps.getPending(args.pendingId, args.userId);
  if (!row || row.conversationId !== args.conversationId || row.status !== "confirmed") return { ok: false, code: "not_executed" };
  const result = await deps.getResult(row.id, args.userId);
  return { ok: true, line: composeConfirmEventLine(row.tool, result, row.id) };
}
