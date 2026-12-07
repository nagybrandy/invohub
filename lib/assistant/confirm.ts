// lib/assistant/confirm.ts
// The ONLY code that runs a prepared action. Reached solely from
// POST /api/assistant/confirm, i.e. from the user's click on a confirm card;
// the agent loop (run.ts) has no path here. Checks, in order: ownership
// (lookup is scoped to the session account), tool, single-use status, expiry,
// content hash against the target's CURRENT state, then an atomic claim, then
// the existing service via the tool's `commit`. Everything is audited.
import { claimPendingAction, computeContentHash, getPendingAction, setPendingStatus, type PendingRow, type PendingStatus } from "@/lib/assistant/pending";
import { getTool } from "@/lib/assistant/registry";
import type { AssistantTool } from "@/lib/assistant/registry";
import type { ActionLogEntry } from "@/lib/assistant/run";
import { logAction } from "@/lib/assistant/store";

export type ConfirmDeps = {
  getPending: (id: string, userId: string) => Promise<PendingRow | null>;
  claim: (id: string, userId: string, now: Date) => Promise<boolean>;
  setStatus: (id: string, status: PendingStatus) => Promise<void>;
  logAction: (entry: ActionLogEntry) => Promise<void> | void;
  getTool: (name: string) => AssistantTool<any> | undefined;
};

const defaultDeps: ConfirmDeps = {
  getPending: getPendingAction,
  claim: claimPendingAction,
  setStatus: setPendingStatus,
  logAction,
  getTool,
};

export type ConfirmFailureCode = "not_found" | "expired" | "changed_since" | "not_pending" | "action_failed";

export type ConfirmOutcome =
  | { ok: true; tool: string; result: unknown; replayed?: boolean }
  | { ok: false; code: ConfirmFailureCode; reason?: string };

export async function confirmPendingAction(
  args: { userId: string; actorId?: string; role?: string; pendingId: string; now?: Date },
  deps: ConfirmDeps = defaultDeps,
): Promise<ConfirmOutcome> {
  const now = args.now ?? new Date();
  const row = await deps.getPending(args.pendingId, args.userId);
  if (!row) return { ok: false, code: "not_found" };

  const tool = deps.getTool(row.tool);
  if (!tool || tool.level !== "confirm" || !tool.commit || !tool.snapshot) return { ok: false, code: "not_found" };

  // Single use: a second click on an executed card is a no-op, not a second run.
  if (row.status === "confirmed" || row.status === "continued") return { ok: true, tool: row.tool, result: null, replayed: true };
  if (row.status !== "pending") return { ok: false, code: "not_pending" };

  if (row.expiresAt.getTime() <= now.getTime()) {
    await deps.setStatus(row.id, "expired");
    return { ok: false, code: "expired" };
  }

  const ctx = { userId: args.userId, actorId: args.actorId, role: args.role, conversationId: row.conversationId };
  const input = row.input as Record<string, unknown>;

  // Atomic claim FIRST: only one of several concurrent confirms proceeds to the checks.
  if (!(await deps.claim(row.id, args.userId, now))) return { ok: false, code: "not_pending" };

  // "Changed since the card was shown": the target must look exactly as it did.
  const current = await tool.snapshot(input, ctx);
  if (current === null || computeContentHash(row.tool, input, current) !== row.contentHash) {
    await deps.setStatus(row.id, "cancelled");
    return { ok: false, code: "changed_since" };
  }

  const audit = (outcome: ActionLogEntry["outcome"], result: unknown) =>
    deps.logAction({
      conversationId: row.conversationId,
      userId: args.userId,
      actorId: args.actorId,
      tool: row.tool,
      level: "confirm",
      input,
      outcome,
      result,
      pendingActionId: row.id,
    });

  try {
    const result = await tool.commit(input, ctx);
    if (!result.ok) {
      await deps.setStatus(row.id, "failed");
      await audit("error", { code: result.code });
      return { ok: false, code: "action_failed", reason: result.code };
    }
    await deps.setStatus(row.id, "confirmed");
    await audit("ok", result.summary);
    return { ok: true, tool: row.tool, result: result.summary };
  } catch (error) {
    console.error("[assistant confirm]", row.tool, error instanceof Error ? error.message : "error");
    await deps.setStatus(row.id, "failed");
    await audit("error", { error: "action failed" });
    return { ok: false, code: "action_failed", reason: "internal" };
  }
}

export async function cancelPendingAction(
  args: { userId: string; pendingId: string },
  deps: Pick<ConfirmDeps, "getPending" | "setStatus"> = defaultDeps,
): Promise<{ ok: true } | { ok: false; code: "not_found" | "not_pending" }> {
  const row = await deps.getPending(args.pendingId, args.userId);
  if (!row) return { ok: false, code: "not_found" };
  if (row.status !== "pending") return { ok: false, code: "not_pending" };
  await deps.setStatus(row.id, "cancelled");
  return { ok: true };
}
