// lib/assistant/launcher.ts
// Rules shared by every assistant launcher (plan §4.2): when a launcher resumes the running
// chat instead of starting a new one, the web "current chat" memory that survives a reload,
// and the ?ask= prefill parameter. Pure helpers; storage access
// is best effort (a UI preference, never business data).

/** A chat is resumed when its last message is younger than this. */
export const RESUME_WINDOW_MS = 30 * 60 * 1000;
/** The docked side panel exists only from this window width. */
export const DOCK_MIN_WIDTH = 1280;
export const DOCK_WIDTH = 440;
/** ?ask= is for short static prompts only. */
export const ASK_PARAM_MAX = 500;

const CURRENT_KEY = "invohub.assistant.current";

export type CurrentChat = { id: string; at: number };

export function isResumable({ hasMessages, lastActivityAt, now }: { hasMessages: boolean; lastActivityAt: number | null; now: number }): boolean {
  if (!hasMessages || lastActivityAt == null) return false;
  const age = now - lastActivityAt;
  return age >= 0 && age < RESUME_WINDOW_MS;
}

function storage(kind: "sessionStorage" | "localStorage"): Storage | null {
  try {
    const s = (globalThis as Record<string, unknown>)[kind] as Storage | undefined;
    return s ?? null;
  } catch {
    return null;
  }
}

export function readCurrentChat(): CurrentChat | null {
  try {
    const raw = storage("sessionStorage")?.getItem(CURRENT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CurrentChat>;
    if (typeof parsed?.id !== "string" || parsed.id === "" || typeof parsed.at !== "number" || !Number.isFinite(parsed.at)) return null;
    return { id: parsed.id, at: parsed.at };
  } catch {
    return null;
  }
}

export function writeCurrentChat(value: CurrentChat): void {
  try {
    storage("sessionStorage")?.setItem(CURRENT_KEY, JSON.stringify(value));
  } catch {
    // Losing it only means a reload starts an empty chat.
  }
}

export function clearCurrentChat(): void {
  try {
    storage("sessionStorage")?.removeItem(CURRENT_KEY);
  } catch {
    // Best effort.
  }
}

export function canDock(width: number): boolean {
  return width >= DOCK_MIN_WIDTH;
}

/**
 * The ?ask= value as composer text, or null. Over-long values are refused rather than cut:
 * the parameter is meant for short static prompts written by us, not for arbitrary text.
 */
export function readAskParam(raw: string | string[] | undefined | null): string | null {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (text === "" || text.length > ASK_PARAM_MAX) return null;
  return text;
}

/** Cmd/Ctrl+K: opens and closes the assistant (the host listens on the window). */
export function isFocusShortcut(e: { key: string; metaKey?: boolean; ctrlKey?: boolean; altKey?: boolean; shiftKey?: boolean }): boolean {
  return e.key.toLowerCase() === "k" && !!(e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey;
}
