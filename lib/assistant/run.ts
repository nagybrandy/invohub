// lib/assistant/run.ts
// Agent loop: model <-> tools, max 8 rounds. Slice 3: read, draft and confirm(prepare) tools.
// Safety is structural (plan §2): the executable set is filtered to
// level read|draft|confirm up front, and a confirm-level tool is only ever
// PREPARED here (its `execute` stores a pending action); the commit step is
// invoked by lib/assistant/confirm.ts on the user's click and nowhere in this file, so a model that has been talked into calling any
// other name (e.g. via text hidden in a partner name) gets "unknown tool" and
// nothing runs. Every call is audited via `logAction`.
import { chatCompletion, type ChatMessage, type CompletionRequest, type CompletionResult } from "@/lib/assistant/openai-client";
import { RESULT_CARD_TYPES, isAssistantCard, type AssistantCard } from "@/lib/assistant/cards";
import { redactDeep, redactSecrets } from "@/lib/assistant/secret-guard";
import { buildSystemPrompt, wrapToolResult } from "@/lib/assistant/prompt";
import { neutralizeEventLines } from "@/lib/assistant/confirm-event";
import { finalizeFaqReply, prepareFaq, type FaqNotice, type FaqSource } from "@/lib/assistant/faq-grounding";
import { openAiToolDefinitions, toolRegistry, type AssistantTool, type ToolContext } from "@/lib/assistant/registry";

export const MAX_ROUNDS = 8;
/** Per user message: at most this many draft-level and confirm-level calls (bounds junk drafts/pending cards). */
export const MAX_DRAFT_CALLS_PER_TURN = 3;
export const MAX_CONFIRM_CALLS_PER_TURN = 3;
export const MAX_TOOL_CALLS_PER_ROUND = 6;

export type ActionLogEntry = {
  conversationId?: string;
  userId: string;
  actorId?: string;
  tool: string;
  level: string;
  input: unknown;
  outcome: "ok" | "error" | "invalid_input";
  result?: unknown;
  /** Set when the call ran because a human confirmed this pending action. */
  pendingActionId?: string;
};

/** A staged upload the server verified for this account. Only these three facts are shown to the model. */
export type RunAttachment = { id: string; mime: string; size: number };

export type RunInput = {
  history: ChatMessage[];
  userMessage: string;
  ctx: ToolContext;
  conversationId?: string;
  attachments?: RunAttachment[];
  /** Tokens this account may still spend today; the turn stops once a round pushes past it. */
  tokenBudget?: number;
  /**
   * The user message is a server-composed `[event]` line (auto-continue after a confirm card),
   * not text the user typed: it is passed as-is, gives tools no user-typed texts and skips FAQ search.
   */
  event?: boolean;
};

export type RunDeps = {
  complete?: (request: CompletionRequest) => Promise<CompletionResult>;
  tools?: AssistantTool<any>[];
  logAction?: (entry: ActionLogEntry) => Promise<void> | void;
  maxRounds?: number;
};

export type RunResult = {
  reply: string;
  toolsUsed: string[];
  truncated: boolean;
  usage: { promptTokens: number; completionTokens: number };
  /** UI cards the tools attached (draft previews, choices). Built server-side, never by the model. */
  cards: AssistantCard[];
  /** Messages produced this turn (user, assistant, tool) for persistence. */
  newMessages: ChatMessage[];
  /** FAQ entries the answer cites (built from the knowledge file, never from model text). */
  sources: FaqSource[];
  /** "tax" when a cited entry is in a tax section: the UI shows the "not tax advice" notice. */
  disclaimer?: "tax";
  /** Fixed server-side notice that replaces the reply (no FAQ match / FAQ unavailable). */
  notice?: FaqNotice;
};

export async function runAssistant(input: RunInput, deps: RunDeps = {}): Promise<RunResult> {
  const complete = deps.complete ?? ((req: CompletionRequest) => chatCompletion(req));
  const logAction = deps.logAction ?? (() => undefined);
  const maxRounds = deps.maxRounds ?? MAX_ROUNDS;
  // The only tools that can ever execute: registered AND read- or draft-level.
  const executable = (deps.tools ?? toolRegistry).filter((t) => t.level === "read" || t.level === "draft" || t.level === "confirm");
  const cards: AssistantCard[] = [];
  const used = { draft: 0, confirm: 0 };
  const definitions = openAiToolDefinitions(executable);

  // Secrets never go to the model or into storage: redact (backstop for the
  // client-side block) before anything is built from the user's words.
  const history = input.history.map((m) =>
    (m.role === "user" || m.role === "assistant") && typeof m.content === "string" ? { ...m, content: redactSecrets(m.content) } : m,
  ) as ChatMessage[];
  // A typed line can never pose as a server event; only the chat route's event path writes one.
  const typed = input.event ? input.userMessage : neutralizeEventLines(redactSecrets(input.userMessage));
  // The model learns of an upload by id, kind, mime and size: no name, no bytes, no SVG text.
  const attachmentLines = (input.attachments ?? []).map((a) => `[attachment id=${a.id} kind=logo mime=${a.mime} size=${a.size}]`);
  const userContent = [typed, ...attachmentLines].join("\n");
  const toolCtx: ToolContext = {
    ...input.ctx,
    conversationId: input.conversationId,
    // Provenance for typed-by-the-user checks: the CURRENT message only (none for a server event).
    userTexts: input.event ? [] : [typed],
  };

  const newMessages: ChatMessage[] = [{ role: "user", content: userContent }];
  // FAQ entries for this turn only: appended to the request, never stored (spec §6.5).
  const faq = prepareFaq(input.event ? "" : typed);
  const toolsUsed: string[] = [];
  const usage = { promptTokens: 0, completionTokens: 0 };

  const log = (entry: Omit<ActionLogEntry, "userId" | "actorId" | "conversationId">) =>
    logAction({ ...entry, input: redactDeep(entry.input), result: redactDeep(entry.result), userId: input.ctx.userId, actorId: input.ctx.actorId, conversationId: input.conversationId });

  for (let round = 0; round < maxRounds; round++) {
    const result = await complete({
      messages: [
        { role: "system", content: buildSystemPrompt() },
        ...history,
        { ...newMessages[0], content: `${userContent}\n\n${faq.block}` } as ChatMessage,
        ...newMessages.slice(1),
      ],
      tools: definitions,
    });
    usage.promptTokens += result.usage.promptTokens;
    usage.completionTokens += result.usage.completionTokens;
    const message = result.message;
    const safeContent = typeof message.content === "string" ? redactSecrets(message.content) : message.content;
    const safeCalls = message.tool_calls?.map((c) => ({ ...c, function: { ...c.function, arguments: redactSecrets(c.function.arguments) } }));
    newMessages.push({ role: "assistant", content: safeContent, tool_calls: safeCalls });

    const calls = message.tool_calls ?? [];
    if (calls.length === 0) {
      const outcome = finalizeFaqReply(safeContent ?? "", faq, toolsUsed);
      // The stored assistant message carries the visible text (markers stripped), not the raw model output.
      newMessages[newMessages.length - 1] = { role: "assistant", content: outcome.reply };
      return { reply: outcome.reply, toolsUsed, truncated: false, usage, newMessages, cards, sources: outcome.sources, disclaimer: outcome.disclaimer, notice: outcome.notice };
    }

    for (const [index, call] of calls.entries()) {
      const name = call.function.name;
      const tool = executable.find((t) => t.name === name);
      let content: string;

      if (index >= MAX_TOOL_CALLS_PER_ROUND) {
        content = wrapToolResult(name, { error: "Too many tool calls in one step; this one was skipped." });
      } else if (!tool) {
        content = wrapToolResult(name, { error: "Error: unknown tool. This tool does not exist or is not available." });
        await log({ tool: name, level: "unknown", input: safeJson(call.function.arguments), outcome: "error", result: { error: "unknown tool" } });
      } else {
        const raw = safeJson(call.function.arguments);
        const parsed = tool.parse(raw);
        if (!parsed.ok) {
          content = wrapToolResult(name, { error: parsed.error });
          await log({ tool: name, level: tool.level, input: raw, outcome: "invalid_input", result: { error: parsed.error } });
        } else if (
          (tool.level === "draft" || tool.level === "confirm") &&
          used[tool.level] >= (tool.level === "draft" ? MAX_DRAFT_CALLS_PER_TURN : MAX_CONFIRM_CALLS_PER_TURN)
        ) {
          content = wrapToolResult(name, { error: "Per-message limit reached for this kind of action. Tell the user and stop." });
          await log({ tool: name, level: tool.level, input: parsed.value, outcome: "error", result: { error: "limit" } });
        } else {
          if (tool.level === "draft" || tool.level === "confirm") used[tool.level] += 1;
          try {
            const rawOutput = await tool.execute(parsed.value, toolCtx);
            // `card` is for the UI only: lift it out so it is not part of what the model reads.
            let output = rawOutput;
            if (rawOutput && typeof rawOutput === "object" && "card" in rawOutput) {
              const { card, ...rest } = rawOutput as { card?: unknown };
              if (isAssistantCard(card)) {
                // Result cards (list, summary): one per type per turn, the last one wins.
                // Invoice cards: one per invoice, so "compare A and B" shows both.
                if (RESULT_CARD_TYPES.has(card.type)) {
                  const at = cards.findIndex(
                    (c) => c.type === card.type && (card.type !== "invoice" || (c.type === "invoice" && c.id === card.id)),
                  );
                  if (at !== -1) cards.splice(at, 1);
                }
                cards.push(card);
              }
              output = rest;
            }
            toolsUsed.push(name);
            content = wrapToolResult(name, output);
            await log({ tool: name, level: tool.level, input: parsed.value, outcome: "ok", result: summarize(output) });
          } catch (error) {
            console.error("[assistant tool]", name, error instanceof Error ? error.message : "error");
            content = wrapToolResult(name, { error: "The tool failed." });
            await log({ tool: name, level: tool.level, input: parsed.value, outcome: "error", result: { error: "tool failed" } });
          }
        }
      }
      newMessages.push({ role: "tool", tool_call_id: call.id, content });
    }
    // Budget check after the round's tool results are recorded, before another model call.
    if (input.tokenBudget !== undefined && usage.promptTokens + usage.completionTokens >= input.tokenBudget) break;
  }

  return { reply: "", toolsUsed, truncated: true, usage, newMessages, cards, sources: [] };
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text || "{}");
  } catch {
    return null;
  }
}

/** Audit rows keep a bounded summary, not the full payload. */
function summarize(output: unknown): unknown {
  const text = JSON.stringify(output ?? null);
  return text.length <= 2000 ? output : { truncated: true, bytes: text.length };
}
