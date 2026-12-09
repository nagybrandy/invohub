// lib/assistant/dictation.ts
// Shared types and pure helpers for composer dictation (plan 2026-12-07 §5). The recorder itself
// is hooks/useDictation.web.ts; native has no recorder in v1 (hooks/useDictation.ts).
import { ApiError } from "@/lib/api/client";

/** The client stops recording here; the server clamps the reported duration to it. */
export const DICTATION_MAX_MS = 60_000;

/** Shorter recordings are not uploaded ("too short"). */
export const DICTATION_MIN_MS = 700;
/** Keeps 60 s of speech around 480 KB, well under the server's 1.5 MB cap. */
export const DICTATION_BITS_PER_SECOND = 64_000;

export type DictationState = "idle" | "listening" | "transcribing" | "denied" | "error";
export type DictationError = "failed" | "tooShort" | "noSpeech" | "rateLimited" | "budget" | "unavailable";

export type Dictation = {
  /** False where recording is impossible (native v1, old browsers): the mic button is not rendered. */
  supported: boolean;
  state: DictationState;
  error?: DictationError;
  /** Time recorded so far, while listening. */
  elapsedMs: number;
  /** Input level 0..1 for the level bars. */
  level: number;
  start: () => Promise<void>;
  /** Stops and transcribes. */
  stop: () => void;
  /** Stops and discards the recording. */
  cancel: () => void;
  /** Clears a denied / error notice. */
  dismiss: () => void;
};

export type DictationOptions = {
  /** UI language, sent as the transcription language hint. */
  language?: string;
  /** Receives the transcript. The composer appends it to the draft; it is never sent automatically. */
  onText: (text: string) => void;
};

const MIME_PREFERENCE = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4"];

export function pickRecorderMime(isTypeSupported: (type: string) => boolean): string | null {
  for (const type of MIME_PREFERENCE) {
    try {
      if (isTypeSupported(type)) return type;
    } catch {
      // Some browsers throw on unknown types; try the next one.
    }
  }
  return null;
}

export function formatClock(ms: number): string {
  const total = Math.floor(Math.max(0, ms) / 1000);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

export function dictationErrorOf(error: unknown): DictationError {
  if (error instanceof ApiError) {
    if (error.code === "token_budget") return "budget";
    if (error.status === 429) return "rateLimited";
    if (error.status === 503) return "unavailable";
  }
  return "failed";
}

/** Native v1 and unsupported browsers. */
export const UNSUPPORTED_DICTATION: Dictation = {
  supported: false,
  state: "idle",
  elapsedMs: 0,
  level: 0,
  start: async () => {},
  stop: () => {},
  cancel: () => {},
  dismiss: () => {},
};
