// lib/assistant/chat-groups.ts
// Pure helpers for the saved-chat list: Ma / Tegnap / Korábban grouping by local day,
// the client-side title filter (no chat text is ever searched or sent anywhere), and the
// short time label on a row.

export type ChatGroupKey = "today" | "yesterday" | "earlier";
type Summary = { id: string; title: string | null; updatedAt: Date };

const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

export function groupConversations<T extends Summary>(list: T[], now: Date = new Date()): { key: ChatGroupKey; items: T[] }[] {
  const today = dayStart(now);
  const yesterday = today - 86_400_000;
  const buckets: Record<ChatGroupKey, T[]> = { today: [], yesterday: [], earlier: [] };
  for (const item of list) {
    const day = dayStart(item.updatedAt);
    buckets[day >= today ? "today" : day >= yesterday ? "yesterday" : "earlier"].push(item);
  }
  return (["today", "yesterday", "earlier"] as const).filter((k) => buckets[k].length > 0).map((key) => ({ key, items: buckets[key] }));
}

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export function matchesTitle(title: string | null, query: string): boolean {
  const q = fold(query).trim();
  if (q === "") return true;
  return title !== null && fold(title).includes(q);
}

export function relativeTimeLabel(date: Date, now: Date = new Date(), lang: string = "hu"): string {
  if (dayStart(date) >= dayStart(now)) {
    return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
  }
  return date.toLocaleDateString(lang === "en" ? "en-GB" : "hu-HU", { month: "2-digit", day: "2-digit" });
}
