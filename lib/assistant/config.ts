// lib/assistant/config.ts
// Kill switch + allow-list for the AI assistant (plan §2.5, §3).
//   ASSISTANT_ENABLED           "true" | "1" turns the feature on; anything else (or unset) = OFF.
//   ASSISTANT_ALLOWED_ACCOUNTS  comma list of account ids / actor ids / e-mails that may use it.
//                               Empty or unset = nobody (fail closed). "*" = everyone (slice 6,
//                               only after the legal sign-off in plan §3).
type Env = Record<string, string | undefined>;

export type AssistantWho = {
  /** The active billing account (session.user.id after requireSession). */
  accountId: string;
  /** The person actually signed in, when working in another account. */
  actorId?: string;
  email?: string;
};

export function assistantFlagOn(env: Env = process.env): boolean {
  const v = env.ASSISTANT_ENABLED?.trim().toLowerCase();
  return v === "true" || v === "1";
}

export function isAssistantEnabledFor(who: AssistantWho, env: Env = process.env): boolean {
  if (!assistantFlagOn(env)) return false;
  const allowed = (env.ASSISTANT_ALLOWED_ACCOUNTS ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  if (allowed.length === 0) return false;
  if (allowed.includes("*")) return true;
  const candidates = [who.accountId, who.actorId, who.email].filter((v): v is string => !!v).map((v) => v.toLowerCase());
  return candidates.some((c) => allowed.includes(c));
}

function intEnv(env: Env, key: string, fallback: number): number {
  const n = Number.parseInt(env[key] ?? "", 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

/** Requests per account per minute. */
export function assistantRateLimitPerMinute(env: Env = process.env): number {
  return intEnv(env, "ASSISTANT_RATE_LIMIT_PER_MINUTE", 20);
}

/** Tokens (prompt + completion) per account per UTC day. */
export function assistantDailyTokenBudget(env: Env = process.env): number {
  return intEnv(env, "ASSISTANT_DAILY_TOKEN_BUDGET", 200_000);
}

/** Dictation (speech-to-text) requests per account per minute: stricter than chat (plan 2026-12-07 §5). */
export function assistantSttRateLimitPerMinute(env: Env = process.env): number {
  return intEnv(env, "ASSISTANT_STT_RATE_LIMIT_PER_MINUTE", 6);
}
