// lib/assistant/event-line.ts
// Client-safe constants for server `[event]` lines (no DB imports): the hook uses
// these to hide auto-continue lines in a reopened chat and to cap auto-continues.
export const EVENT_PREFIX = "[event] ";
/** Auto-continues allowed between two messages the user typed (or submitted). */
export const MAX_AUTO_CONTINUES = 3;

const EVENT_LINE_RE = /^\s*\[event\]/i;
export function isEventLine(content: unknown): boolean {
  return typeof content === "string" && EVENT_LINE_RE.test(content);
}
