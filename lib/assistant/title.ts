// lib/assistant/title.ts
// Deterministic chat titles (spec §4): from the first user message, no model call.
// Model-written titles come later.
import { redactSecrets } from "@/lib/assistant/secret-guard";

export const TITLE_MAX_CHARS = 48;

export function deriveConversationTitle(text: string): string | null {
  const clean = redactSecrets(text).replace(/\s+/g, " ").trim();
  if (clean === "") return null;
  if (clean.length <= TITLE_MAX_CHARS) return clean;
  const head = clean.slice(0, TITLE_MAX_CHARS + 1);
  const lastSpace = head.lastIndexOf(" ");
  const cut = lastSpace > 0 ? head.slice(0, lastSpace) : clean.slice(0, TITLE_MAX_CHARS);
  return `${cut.replace(/[\s,;:.]+$/, "")}…`;
}
