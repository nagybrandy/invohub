// hooks/useAssistantConversations.ts
// The signed-in person's saved assistant chats: list, rename, delete. Server data only;
// the list is fetched when `enabled` (the assistant is on) and refreshed after each send.
import * as React from "react";
import { apiFetch } from "@/lib/api/client";

export type ConversationSummary = { id: string; title: string | null; updatedAt: Date };

type Row = { id: string; title: string | null; updatedAt: string };

const sortNewest = (rows: ConversationSummary[]) => [...rows].sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());

export function useAssistantConversations(enabled: boolean) {
  const [conversations, setConversations] = React.useState<ConversationSummary[]>([]);
  const [loading, setLoading] = React.useState(false);

  const refresh = React.useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ conversations: Row[] }>("/api/assistant/conversations");
      setConversations(sortNewest(res.conversations.map((r) => ({ ...r, updatedAt: new Date(r.updatedAt) }))));
    } catch {
      // A failed refresh keeps the last list; the chat itself keeps working.
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    if (enabled) void refresh();
  }, [enabled, refresh]);

  const rename = React.useCallback(async (id: string, title: string) => {
    const res = await apiFetch<{ renamed: boolean; title?: string }>(`/api/assistant/conversations/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify({ title }),
    });
    setConversations((prev) => prev.map((c) => (c.id === id ? { ...c, title: res.title ?? title } : c)));
  }, []);

  /** Hard delete. Rejects on failure and keeps the row. */
  const remove = React.useCallback(async (id: string) => {
    await apiFetch(`/api/assistant/conversations/${encodeURIComponent(id)}`, { method: "DELETE" });
    setConversations((prev) => prev.filter((c) => c.id !== id));
  }, []);

  return { conversations, loading, refresh, rename, remove };
}
