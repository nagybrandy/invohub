// lib/assistant/openai-client.ts
// Thin wrapper over the OpenAI Chat Completions API (tool calling) using plain
// fetch — no SDK dependency. Easy to mock: tests inject `fetcher`/`env`.
//   OPENAI_API_KEY  required (set by the owner in Vercel; never logged, never in errors)
//   OPENAI_MODEL    optional, defaults to DEFAULT_OPENAI_MODEL
// Every call sends `store: false` so OpenAI does not retain the conversation,
// a hard completion-token cap and a timeout.
type Env = Record<string, string | undefined>;
type Fetcher = (input: string, init: RequestInit) => Promise<Response>;

export const DEFAULT_OPENAI_MODEL = "gpt-4.1-mini";
export const DEFAULT_TIMEOUT_MS = 30_000;
export const DEFAULT_MAX_COMPLETION_TOKENS = 1_024;

export class AssistantUnavailableError extends Error {
  constructor(message = "The assistant is not configured.") {
    super(message);
    this.name = "AssistantUnavailableError";
  }
}

export type ToolCall = { id: string; type: "function"; function: { name: string; arguments: string } };

export type ChatMessage =
  | { role: "system" | "user"; content: string }
  | { role: "assistant"; content: string | null; tool_calls?: ToolCall[] }
  | { role: "tool"; tool_call_id: string; content: string };

export type OpenAiToolDefinition = {
  type: "function";
  function: { name: string; description: string; parameters: Record<string, unknown> };
};

export type CompletionResult = {
  message: { role: "assistant"; content: string | null; tool_calls?: ToolCall[] };
  usage: { promptTokens: number; completionTokens: number };
};

export type CompletionRequest = {
  messages: ChatMessage[];
  tools?: OpenAiToolDefinition[];
  maxTokens?: number;
};

export async function chatCompletion(
  request: CompletionRequest,
  deps: { env?: Env; fetcher?: Fetcher; timeoutMs?: number } = {},
): Promise<CompletionResult> {
  const env = deps.env ?? process.env;
  const apiKey = env.OPENAI_API_KEY?.trim();
  if (!apiKey) throw new AssistantUnavailableError();

  const fetcher: Fetcher = deps.fetcher ?? ((input, init) => fetch(input, init));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), deps.timeoutMs ?? DEFAULT_TIMEOUT_MS);

  const body: Record<string, unknown> = {
    model: env.OPENAI_MODEL?.trim() || DEFAULT_OPENAI_MODEL,
    messages: request.messages,
    store: false,
    max_completion_tokens: request.maxTokens ?? DEFAULT_MAX_COMPLETION_TOKENS,
  };
  if (request.tools && request.tools.length > 0) body.tools = request.tools;

  try {
    const response = await fetcher("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!response.ok) {
      // Deliberately omit the provider's body: it can echo request content.
      throw new Error(`OpenAI request failed (${response.status}).`);
    }
    const json = (await response.json()) as {
      choices?: { message?: CompletionResult["message"] }[];
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    const message = json.choices?.[0]?.message;
    if (!message) throw new Error("OpenAI returned no message.");
    return {
      message: { role: "assistant", content: message.content ?? null, tool_calls: message.tool_calls },
      usage: { promptTokens: json.usage?.prompt_tokens ?? 0, completionTokens: json.usage?.completion_tokens ?? 0 },
    };
  } catch (error) {
    if ((error as { name?: string })?.name === "AbortError") throw new Error("OpenAI request timed out.");
    throw error;
  } finally {
    clearTimeout(timer);
  }
}
