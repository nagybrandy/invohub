// lib/assistant/tools/types.ts
import type { ParseResult } from "@/lib/assistant/tools/validate";

/** read = no side effects; draft/write/confirm arrive in later slices (plan §9). */
export type ToolLevel = "read" | "draft" | "write" | "confirm";

/** Server-resolved scope. The model never supplies or sees these ids. */
export type ToolContext = {
  userId: string;
  actorId?: string;
  conversationId?: string;
  /** The signed-in person's role (same rule as POST /api/clients). */
  role?: string;
  /**
   * What the USER typed in this conversation (secrets already redacted), oldest
   * first. Lets a tool insist that a high-risk value (a bank account number)
   * came from the user's own words and not from tool output or a file.
   */
  userTexts?: string[];
};

/** Outcome of a confirmed action. `code` is machine-readable and shown (translated) to the user. */
export type CommitResult = { ok: true; summary: Record<string, unknown> } | { ok: false; code: string; message?: string };

export type AssistantTool<I = unknown> = {
  name: string;
  description: string;
  level: ToolLevel;
  /** JSON Schema sent to the model. Must not contain user/account id fields. */
  parameters: Record<string, unknown>;
  parse: (raw: unknown) => ParseResult<I>;
  /**
   * What the MODEL triggers. For a confirm-level tool this only PREPARES: it
   * stores a pending action and returns a card. It never performs the action.
   */
  execute: (input: I, ctx: ToolContext) => Promise<unknown>;
  /**
   * Confirm-level only. Current state of the target, folded into the pending
   * action's content hash; null when the target is gone. Called by the confirm
   * route to detect "changed since the card was shown".
   */
  snapshot?: (input: I, ctx: ToolContext) => Promise<unknown | null>;
  /**
   * Confirm-level only. Performs the action through the existing service. Called
   * ONLY by lib/assistant/confirm.ts (the user's click), never by the agent loop.
   */
  commit?: (input: I, ctx: ToolContext) => Promise<CommitResult>;
};
