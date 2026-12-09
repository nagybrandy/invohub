// lib/assistant/transcribe.ts
// Server-side speech-to-text for the assistant composer (plan 2026-12-07 §5). Plain fetch to
// OpenAI's /v1/audio/transcriptions, no SDK; tests inject `fetcher`/`env`.
//   OPENAI_API_KEY            required (same key as chat; never logged, never in errors)
//   OPENAI_TRANSCRIBE_MODEL   optional, defaults to DEFAULT_TRANSCRIBE_MODEL
// Nothing is stored here: the audio lives only in this request, and the text goes back to the
// composer, which never sends it by itself. Secrets in the text are redacted like chat text.
import { DICTATION_MAX_MS } from "@/lib/assistant/dictation";
import { AssistantUnavailableError } from "@/lib/assistant/openai-client";
import { redactSecrets } from "@/lib/assistant/secret-guard";

type Env = Record<string, string | undefined>;
type Fetcher = (input: string, init: RequestInit) => Promise<Response>;

export const DEFAULT_TRANSCRIBE_MODEL = "gpt-4o-mini-transcribe";
export const TRANSCRIBE_TIMEOUT_MS = 30_000;
/** 1.5 MB: a 60 s recording at the client's 64 kbit/s is about 480 KB, so this leaves room for Safari's AAC. */
export const TRANSCRIBE_MAX_BYTES = 1_500_000;
export { DICTATION_MAX_MS };
/** Same cap as a chat message. */
export const TRANSCRIPT_MAX_CHARS = 4000;

/** Accepted container types (MediaRecorder: Chrome/Firefox webm or ogg opus, Safari mp4). Each maps to a file extension OpenAI accepts. */
const AUDIO_TYPES: Record<string, string> = {
  "audio/webm": "webm",
  "audio/ogg": "ogg",
  "audio/mp4": "mp4",
  "audio/mpeg": "mp3",
  "audio/wav": "wav",
  "audio/x-m4a": "m4a",
};

/** "audio/webm;codecs=opus" -> "audio/webm"; anything outside the allow-list -> null. */
export function normalizeAudioType(contentType: string | null | undefined): string | null {
  const base = (contentType ?? "").split(";")[0].trim().toLowerCase();
  return base in AUDIO_TYPES ? base : null;
}

/** The UI language as an ISO-639-1 hint; only languages the app ships. */
export function transcribeLanguage(lang: string | null | undefined): "hu" | "en" | undefined {
  const base = (lang ?? "").split("-")[0].trim().toLowerCase();
  return base === "hu" || base === "en" ? base : undefined;
}

export type TranscribeInput = { audio: Uint8Array; mime: string; language?: string | null };
export type TranscribeResult = { text: string; usage: { promptTokens: number; completionTokens: number } };

export async function transcribeAudio(
  input: TranscribeInput,
  deps: { env?: Env; fetcher?: Fetcher; timeoutMs?: number } = {},
): Promise<TranscribeResult> {
  const env = deps.env ?? process.env;
  const apiKey = env.OPENAI_API_KEY?.trim();
  if (!apiKey) throw new AssistantUnavailableError();

  const mime = normalizeAudioType(input.mime);
  if (!mime) throw new Error("Unsupported audio type.");
  if (input.audio.byteLength === 0 || input.audio.byteLength > TRANSCRIBE_MAX_BYTES) throw new Error("Audio size out of range.");

  const form = new FormData();
  form.append("file", new Blob([input.audio as BlobPart], { type: mime }), `audio.${AUDIO_TYPES[mime]}`);
  form.append("model", env.OPENAI_TRANSCRIBE_MODEL?.trim() || DEFAULT_TRANSCRIBE_MODEL);
  form.append("response_format", "json");
  const language = transcribeLanguage(input.language);
  if (language) form.append("language", language);

  const fetcher: Fetcher = deps.fetcher ?? ((url, init) => fetch(url, init));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), deps.timeoutMs ?? TRANSCRIBE_TIMEOUT_MS);
  try {
    const response = await fetcher("https://api.openai.com/v1/audio/transcriptions", {
      method: "POST",
      // No Content-Type: fetch writes the multipart boundary.
      headers: { Authorization: `Bearer ${apiKey}` },
      body: form,
      signal: controller.signal,
    });
    if (!response.ok) {
      // Deliberately omit the provider's body: it can echo what was said.
      throw new Error(`OpenAI transcription failed (${response.status}).`);
    }
    const json = (await response.json()) as { text?: unknown; usage?: { input_tokens?: number; output_tokens?: number } };
    const raw = typeof json.text === "string" ? json.text.trim() : "";
    const text = redactSecrets(raw).slice(0, TRANSCRIPT_MAX_CHARS);
    const promptTokens = Number(json.usage?.input_tokens) || 0;
    const reportedCompletion = Number(json.usage?.output_tokens) || 0;
    // A model that reports no token usage still has to count against the daily budget.
    const completionTokens = promptTokens + reportedCompletion > 0 ? reportedCompletion : Math.max(1, Math.ceil(raw.length / 4));
    return { text, usage: { promptTokens, completionTokens } };
  } catch (error) {
    if ((error as { name?: string })?.name === "AbortError") throw new Error("OpenAI transcription timed out.");
    throw error;
  } finally {
    clearTimeout(timer);
  }
}
