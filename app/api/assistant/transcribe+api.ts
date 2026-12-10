// app/api/assistant/transcribe+api.ts
// Dictation for the assistant composer (plan 2026-12-07 §5). Raw audio body in, `{ text }` out.
// Gates, in order: session -> kill switch / allow-list (404) -> own limiter
// `assistant-stt:${userId}` (6/min) -> audio type allow-list (415) -> size cap (413, declared
// and actual) -> daily token budget -> transcription. Audio and text are neither stored nor
// logged: the audit row holds bytes and duration only, and no conversation message is written.
// The text goes back to the composer, which never sends it by itself.
import { aiConsentPersonId, aiConsentRequiredResponse, hasAiConsent } from "@/lib/assistant/consent";
import { checkRateLimitShared } from "@/lib/api/rate-limit-shared";
import { jsonResponse, requireSession, unauthorizedResponse } from "@/lib/api/session";
import { assistantDailyTokenBudget, assistantSttRateLimitPerMinute, isAssistantEnabledFor } from "@/lib/assistant/config";
import { AssistantUnavailableError } from "@/lib/assistant/openai-client";
import { logAction, recordUsage, tokensUsedToday } from "@/lib/assistant/store";
import { DICTATION_MAX_MS, TRANSCRIBE_MAX_BYTES, normalizeAudioType, transcribeAudio } from "@/lib/assistant/transcribe";

type SessionLike = { user: { id: string; email?: string | null }; scope?: { actorId?: string } };

class TooLargeError extends Error {}

/** Reads the body but stops as soon as it passes the cap (a missing or false Content-Length cannot get past it). */
async function readCapped(request: Request, cap: number): Promise<Uint8Array> {
  if (!request.body) return new Uint8Array(0);
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > cap) {
      await reader.cancel().catch(() => {});
      throw new TooLargeError();
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}

/** Client-reported length, only for the audit row: a whole number of ms within the recording cap, else null. */
function durationOf(raw: string | null): number | null {
  if (raw === null || !/^\d{1,9}$/.test(raw)) return null;
  return Math.min(Number(raw), DICTATION_MAX_MS);
}

export async function POST(request: Request) {
  const session = (await requireSession(request)) as SessionLike | null;
  if (!session) return unauthorizedResponse();

  const userId = session.user.id;
  const actorId = session.scope?.actorId;
  if (!isAssistantEnabledFor({ accountId: userId, actorId, email: session.user.email ?? undefined })) {
    return jsonResponse({ error: "Not found" }, 404);
  }

  // App Store 5.1.2(i): no audio reaches the AI provider before the person agreed.
  if (!(await hasAiConsent(aiConsentPersonId(session)))) return aiConsentRequiredResponse();

  const limit = await checkRateLimitShared(`assistant-stt:${userId}`, assistantSttRateLimitPerMinute(), 60_000);
  if (!limit.allowed) {
    return Response.json(
      { error: "Too many requests. Try again shortly.", code: "rate_limited" },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } },
    );
  }

  const url = new URL(request.url);
  // Only `lang` and `durationMs` are read from the query; anything else (a userId) is ignored.
  const language = url.searchParams.get("lang");
  const durationMs = durationOf(url.searchParams.get("durationMs"));

  const mime = normalizeAudioType(request.headers.get("content-type"));
  if (!mime) return jsonResponse({ error: "Unsupported audio type.", code: "unsupportedType" }, 415);

  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > TRANSCRIBE_MAX_BYTES) {
    return jsonResponse({ error: "Recording too large.", code: "tooLarge" }, 413);
  }

  let audio: Uint8Array;
  try {
    audio = await readCapped(request, TRANSCRIBE_MAX_BYTES);
  } catch (error) {
    if (error instanceof TooLargeError) return jsonResponse({ error: "Recording too large.", code: "tooLarge" }, 413);
    return jsonResponse({ error: "Invalid body.", code: "invalidBody" }, 400);
  }
  if (audio.byteLength === 0) return jsonResponse({ error: "Empty recording.", code: "empty" }, 400);

  try {
    const used = await tokensUsedToday(userId);
    if (used >= assistantDailyTokenBudget()) {
      return jsonResponse({ error: "Daily assistant budget reached.", code: "token_budget" }, 429);
    }
  } catch (error) {
    console.error("[POST /api/assistant/transcribe] budget check failed", error instanceof Error ? error.message : "failed");
    return jsonResponse({ error: "Transcription failed.", code: "failed" }, 500);
  }

  const auditInput = { bytes: audio.byteLength, durationMs };
  try {
    const result = await transcribeAudio({ audio, mime, language });
    try {
      await recordUsage(userId, result.usage);
    } catch (error) {
      console.error("[POST /api/assistant/transcribe] usage ledger failed", error instanceof Error ? error.message : "failed");
    }
    await logAction({ userId, actorId, tool: "transcribe", level: "read", input: auditInput, outcome: "ok" });
    return jsonResponse({ text: result.text });
  } catch (error) {
    await logAction({ userId, actorId, tool: "transcribe", level: "read", input: auditInput, outcome: "error" });
    if (error instanceof AssistantUnavailableError) {
      return jsonResponse({ error: "Dictation is not available.", code: "unavailable" }, 503);
    }
    // The message is ours (status code or timeout), never the provider's body.
    console.error("[POST /api/assistant/transcribe]", error instanceof Error ? error.message : "failed");
    return jsonResponse({ error: "Transcription failed.", code: "failed" }, 502);
  }
}
