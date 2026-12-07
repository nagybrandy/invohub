// lib/assistant/event-line.ts
// Client-safe constants for server `[event]` lines (no DB imports): the hook uses
// these to hide auto-continue lines in a reopened chat and to cap auto-continues.
export const EVENT_PREFIX = "[event] ";
/** Auto-continues allowed between two messages the user typed (or submitted). */
export const MAX_AUTO_CONTINUES = 3;

// Leading whitespace AND invisible format characters (zero-width space, BOM, ...) are skipped.
const EVENT_LINE_RE = /^[\s\p{Cf}]*\[event\]/iu;
export function isEventLine(content: unknown): boolean {
  return typeof content === "string" && EVENT_LINE_RE.test(content);
}
