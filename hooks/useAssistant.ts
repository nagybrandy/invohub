// hooks/useAssistant.ts
// Client for POST/GET /api/assistant/chat. Business data stays server-side:
// the hook only holds the visible transcript and the conversation id.
import * as React from "react";
import type { AssistantCard } from "@/lib/assistant/cards";
import { apiFetch } from "@/lib/api/client";

export type AssistantMessage = { role: "user" | "assistant"; content: string; cards?: AssistantCard[] };

/** True only when the server says the assistant is on for this user (kill switch + allow-list). */
export function useAssistantAvailable(): boolean {
  const [available, setAvailable] = React.useState(false);
  React.useEffect(() => {
    let cancelled = false;
    Promise.resolve(apiFetch<{ enabled?: boolean }>("/api/assistant/chat"))
      .then((res) => {
        if (!cancelled) setAvailable(res?.enabled === true);
      })
      .catch(() => {
        if (!cancelled) setAvailable(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);
  return available;
}

export type ConfirmState = {
  status: "busy" | "done" | "error" | "cancelled";
  result?: Record<string, unknown> | null;
  code?: string;
};

export function useAssistant() {
  // Per pending action: what happened after the user pressed a card button.
  const [actions, setActions] = React.useState<Record<string, ConfirmState>>({});
  const [messages, setMessages] = React.useState<AssistantMessage[]>([]);
  const [sending, setSending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const conversationId = React.useRef<string | undefined>(undefined);

  const send = React.useCallback(async (text: string) => {
    const message = text.trim();
    if (!message) return;
    setError(null);
    setSending(true);
    setMessages((prev) => [...prev, { role: "user", content: message }]);
    try {
      const res = await apiFetch<{ conversationId: string; reply: string; cards?: AssistantCard[] }>("/api/assistant/chat", {
        method: "POST",
        body: JSON.stringify({ message, conversationId: conversationId.current }),
      });
      conversationId.current = res.conversationId;
      setMessages((prev) => [...prev, { role: "assistant", content: res.reply, ...(res.cards?.length ? { cards: res.cards } : {}) }]);
    } catch (err) {
      setError((err as { code?: string })?.code ?? "generic");
    } finally {
      setSending(false);
    }
  }, []);

  // The user's click on a confirm card. Goes straight to the confirm endpoint:
  // the model is not involved and cannot do this on the user's behalf.
  const confirm = React.useCallback(async (pendingId: string) => {
    setActions((prev) => ({ ...prev, [pendingId]: { status: "busy" } }));
    try {
      const res = await apiFetch<{ result?: Record<string, unknown> | null }>("/api/assistant/confirm", {
        method: "POST",
        body: JSON.stringify({ pendingId }),
      });
      setActions((prev) => ({ ...prev, [pendingId]: { status: "done", result: res.result ?? null } }));
    } catch (err) {
      setActions((prev) => ({ ...prev, [pendingId]: { status: "error", code: (err as { code?: string })?.code ?? "generic" } }));
    }
  }, []);

  const cancel = React.useCallback(async (pendingId: string) => {
    setActions((prev) => ({ ...prev, [pendingId]: { status: "busy" } }));
    try {
      await apiFetch("/api/assistant/confirm", { method: "POST", body: JSON.stringify({ pendingId, decision: "cancel" }) });
      setActions((prev) => ({ ...prev, [pendingId]: { status: "cancelled" } }));
    } catch (err) {
      setActions((prev) => ({ ...prev, [pendingId]: { status: "error", code: (err as { code?: string })?.code ?? "generic" } }));
    }
  }, []);

  const reset = React.useCallback(() => {
    setActions({});
    conversationId.current = undefined;
    setMessages([]);
    setError(null);
  }, []);

  return { messages, sending, error, send, reset, actions, confirm, cancel };
}
