// lib/assistant/pending.ts
// Pending actions (plan §2.1): an irreversible action the assistant PREPARED
// and that only the user's click may run. A row stores the tool, the
// server-resolved input, and a content hash over (tool, canonical input, the
// target's state when the card was shown). Statuses (free text in the table):
//   pending -> executing (atomic claim) -> confirmed | failed
//   pending -> cancelled | expired
import { createHash } from "crypto";
import { and, eq, gt } from "drizzle-orm";
import { db } from "@/db";
import { assistantPendingAction } from "@/db/schema";
import { createId } from "@/lib/id";

/** Cards are valid for 10 minutes (plan §2.1). */
export const PENDING_TTL_MS = 10 * 60_000;

export type PendingStatus = "pending" | "executing" | "confirmed" | "failed" | "cancelled" | "expired";

export type PendingRow = typeof assistantPendingAction.$inferSelect;

/** Deterministic JSON: object keys sorted at every depth. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
}

export function computeContentHash(tool: string, input: unknown, state: unknown): string {
  return createHash("sha256").update(canonicalJson({ tool, input, state })).digest("hex");
}

export async function createPendingAction(args: {
  conversationId: string;
  userId: string;
  tool: string;
  input: Record<string, unknown>;
  state: unknown;
}): Promise<{ id: string; expiresAt: string }> {
  const id = createId();
  const expiresAt = new Date(Date.now() + PENDING_TTL_MS);
  await db.insert(assistantPendingAction).values({
    id,
    conversationId: args.conversationId,
    userId: args.userId,
    tool: args.tool,
    input: args.input,
    contentHash: computeContentHash(args.tool, args.input, args.state),
    status: "pending",
    expiresAt,
  });
  return { id, expiresAt: expiresAt.toISOString() };
}

/** Scoped by account: someone else's id looks exactly like a missing one. */
export async function getPendingAction(id: string, userId: string): Promise<PendingRow | null> {
  const [row] = await db
    .select()
    .from(assistantPendingAction)
    .where(and(eq(assistantPendingAction.id, id), eq(assistantPendingAction.userId, userId)))
    .limit(1);
  return row ?? null;
}

/**
 * Atomically moves pending -> executing, only if still pending and unexpired.
 * Of two concurrent confirms exactly one gets `true`.
 */
export async function claimPendingAction(id: string, userId: string, now: Date): Promise<boolean> {
  const rows = await db
    .update(assistantPendingAction)
    .set({ status: "executing" })
    .where(
      and(
        eq(assistantPendingAction.id, id),
        eq(assistantPendingAction.userId, userId),
        eq(assistantPendingAction.status, "pending"),
        gt(assistantPendingAction.expiresAt, now),
      ),
    )
    .returning({ id: assistantPendingAction.id });
  return rows.length === 1;
}

export async function setPendingStatus(id: string, status: PendingStatus): Promise<void> {
  await db
    .update(assistantPendingAction)
    .set({ status, resolvedAt: new Date() })
    .where(eq(assistantPendingAction.id, id));
}
