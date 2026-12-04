// lib/assistant/tools/types.ts
import type { ParseResult } from "@/lib/assistant/tools/validate";

/** read = no side effects; draft/write/confirm arrive in later slices (plan §9). */
export type ToolLevel = "read" | "draft" | "write" | "confirm";

/** Server-resolved scope. The model never supplies or sees these ids. */
export type ToolContext = { userId: string; actorId?: string };

export type AssistantTool<I = unknown> = {
  name: string;
  description: string;
  level: ToolLevel;
  /** JSON Schema sent to the model. Must not contain user/account id fields. */
  parameters: Record<string, unknown>;
  parse: (raw: unknown) => ParseResult<I>;
  execute: (input: I, ctx: ToolContext) => Promise<unknown>;
};
