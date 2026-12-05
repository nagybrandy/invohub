// hooks/useAssistant.ts
// Client for POST/GET /api/assistant/chat. Business data stays server-side:
// the hook only holds the visible transcript and the conversation id.
import * as React from "react";
import type { AssistantCard, SecureFormKind } from "@/lib/assistant/cards";
import { apiFetch } from "@/lib/api/client";

/** What the chip in a user bubble shows. Never the bytes, never sent to the model. */
export type AttachmentInfo = { id: string; mime: string; size: number; name?: string };

export type AssistantMessage = {
  role: "user" | "assistant";
  /** What the bubble shows. For a user choice this is the label, not the id-bearing text sent to the API. */
  content: string;
  cards?: AssistantCard[];
  /** Read/draft tools the server ran for this answer (drives the "Megnézte: …" trail). */
  toolsUsed?: string[];
  /** A file the user attached to this message (read-only chip). */
  attachment?: AttachmentInfo;
};

export type SendOptions = {
  /** Visible bubble text when it differs from what is sent (e.g. a choice carrying a server id). */
  display?: string;
  /** One staged upload (see uploadAttachment); the server resolves it, the model only sees its id. */
  attachment?: AttachmentInfo;
};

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
  const lastSent = React.useRef<{ text: string; options?: SendOptions } | null>(null);

  const post = React.useCallback(async (message: string, attachment?: AttachmentInfo) => {
    setError(null);
    setSending(true);
    try {
      const res = await apiFetch<{ conversationId: string; reply: string; cards?: AssistantCard[]; toolsUsed?: string[] }>(
        "/api/assistant/chat",
        {
          method: "POST",
          body: JSON.stringify({
            message,
            conversationId: conversationId.current,
            ...(attachment ? { attachmentIds: [attachment.id] } : {}),
          }),
        },
      );
      conversationId.current = res.conversationId;
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          content: res.reply,
          ...(res.cards?.length ? { cards: res.cards } : {}),
          ...(res.toolsUsed?.length ? { toolsUsed: res.toolsUsed } : {}),
        },
      ]);
    } catch (err) {
      setError((err as { code?: string })?.code ?? "generic");
    } finally {
      setSending(false);
    }
  }, []);

  const send = React.useCallback(
    async (text: string, options?: SendOptions) => {
      const message = text.trim();
      if (!message) return;
      lastSent.current = { text: message, options };
      setMessages((prev) => [
        ...prev,
        { role: "user", content: options?.display ?? message, ...(options?.attachment ? { attachment: options.attachment } : {}) },
      ]);
      await post(message, options?.attachment);
    },
    [post],
  );

  /** Re-sends the last user message after a failure; the bubble is already on screen. */
  const retry = React.useCallback(async () => {
    if (!lastSent.current) return;
    await post(lastSent.current.text, lastSent.current.options?.attachment);
  }, [post]);

  /**
   * Stages a logo file on the server (same validator as the settings upload).
   * Resolves with the id/mime/size the model will be told about; rejects with
   * an error carrying the logo error `code` (tooLarge, unsupportedType, ...).
   */
  const uploadAttachment = React.useCallback(async (base64: string): Promise<AttachmentInfo> => {
    const res = await apiFetch<{ attachment: AttachmentInfo }>("/api/assistant/attachment", {
      method: "POST",
      body: JSON.stringify({ base64 }),
    });
    return res.attachment;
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

  /** Local-only: puts a secure form card in the transcript (nothing is sent to the server or the model). */
  const showSecureForm = React.useCallback((kind: SecureFormKind) => {
    setMessages((prev) => [...prev, { role: "assistant", content: "", cards: [{ type: "secureForm", kind }] }]);
  }, []);

  const reset = React.useCallback(() => {
    setActions({});
    conversationId.current = undefined;
    lastSent.current = null;
    setMessages([]);
    setError(null);
  }, []);

  return { messages, sending, error, send, retry, uploadAttachment, showSecureForm, reset, actions, confirm, cancel };
}
