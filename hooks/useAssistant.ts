// hooks/useAssistant.ts
// Client for POST/GET /api/assistant/chat. Business data stays server-side:
// the hook only holds the visible transcript and the conversation id.
import * as React from "react";
import type { AssistantCard, FormCardData, InvoiceFormValues, PartnerFormValues, ReceiptFormValues, SecureFormKind } from "@/lib/assistant/cards";
import type { FormError } from "@/lib/assistant/forms/invoice-form";
import { apiFetch } from "@/lib/api/client";
import { MAX_AUTO_CONTINUES, isEventLine } from "@/lib/assistant/event-line";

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
  /** DigitalConto FAQ entries this answer cites (built by the server from the knowledge file). */
  sources?: FaqSource[];
  /** "tax" when a cited FAQ entry is in a tax section: shows the "not tax advice" notice. */
  disclaimer?: "tax";
  /** Fixed server-side notice shown instead of text: no FAQ match, FAQ unavailable, or a form saved a draft. */
  notice?: AssistantNotice;
  /** The stored partner name a notice talks about ("formPartnerExists"). */
  noticeName?: string;
  /** On a user message: this is the submission of a form card (the bubble shows a fixed line, not text). */
  formSubmit?: { formId: string; values: InvoiceFormValues | PartnerFormValues | ReceiptFormValues };
};

export type AssistantNotice = "noMatch" | "unavailable" | "formDraftCreated" | "formPartnerReady" | "formPartnerExists" | "formReceiptReady";

/** Notices a form submit leaves behind: the stored result message that marks a submission as finished. */
export const FORM_RESULT_NOTICES: AssistantNotice[] = ["formDraftCreated", "formPartnerReady", "formPartnerExists", "formReceiptReady"];

export type FaqSource = { id: string; question: string; url: string; sectionTitle: string; fetchedAt: string };

type ChatResponse = {
  conversationId: string;
  reply: string;
  cards?: AssistantCard[];
  toolsUsed?: string[];
  sources?: FaqSource[];
  disclaimer?: "tax";
  notice?: AssistantNotice;
  title?: string;
};

type StoredUi = Partial<Pick<AssistantMessage, "cards" | "toolsUsed" | "sources" | "disclaimer" | "notice" | "noticeName" | "formSubmit">>;

/** Optional fields only when present, so a plain answer stays { role, content }. */
function answerExtras(src: StoredUi | ChatResponse | null | undefined) {
  return {
    ...(src?.cards?.length ? { cards: src.cards } : {}),
    ...(src?.toolsUsed?.length ? { toolsUsed: src.toolsUsed } : {}),
    ...(src?.sources?.length ? { sources: src.sources } : {}),
    ...(src?.disclaimer ? { disclaimer: src.disclaimer } : {}),
    ...(src?.notice ? { notice: src.notice } : {}),
    ...(src && "noticeName" in src && src.noticeName ? { noticeName: src.noticeName } : {}),
  };
}

export type SendOptions = {
  /** Visible bubble text when it differs from what is sent (e.g. a choice carrying a server id). */
  display?: string;
  /** One staged upload (see uploadAttachment); the server resolves it, the model only sees its id. */
  attachment?: AttachmentInfo;
};

export type AssistantAccess = {
  /** The server says the assistant is on for this user (kill switch + allow-list). */
  available: boolean;
  /** The person agreed that data may go to the external AI provider (App Store 5.1.2(i)). */
  consented: boolean;
  /** Records the agreement (POST /api/assistant/consent). Throws when the call fails. */
  agree: () => Promise<void>;
  /** The server has answered (until then `available` is false). Optional so test mocks may leave it out. */
  ready?: boolean;
};

export function useAssistantAccess(): AssistantAccess {
  const [available, setAvailable] = React.useState(false);
  const [consented, setConsented] = React.useState(false);
  const [ready, setReady] = React.useState(false);
  React.useEffect(() => {
    let cancelled = false;
    Promise.resolve(apiFetch<{ enabled?: boolean; consented?: boolean }>("/api/assistant/chat"))
      .then((res) => {
        if (cancelled) return;
        setAvailable(res?.enabled === true);
        setConsented(res?.consented === true);
        setReady(true);
      })
      .catch(() => {
        if (cancelled) return;
        setAvailable(false);
        setReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);
  const agree = React.useCallback(async () => {
    await apiFetch("/api/assistant/consent", { method: "POST", body: JSON.stringify({ agree: true }) });
    setConsented(true);
  }, []);
  return { available, consented, agree, ready };
}

/** True only when the server says the assistant is on for this user (kill switch + allow-list). */
export function useAssistantAvailable(): boolean {
  return useAssistantAccess().available;
}

export type ConfirmState = {
  status: "busy" | "done" | "error" | "cancelled";
  result?: Record<string, unknown> | null;
  code?: string;
};

/** Per form card (by formId): a submit in flight, done, or refused with the server's {path, code} list. */
export type FormState = { status: "busy" | "done" | "error"; errors?: FormError[]; code?: string };

export type UseAssistantOptions = {
  /** Called after an answer when the server created or titled the conversation (refresh the chat list). */
  onSaved?: (info: { conversationId: string; title?: string }) => void;
};

export function useAssistant(options: UseAssistantOptions = {}) {
  const onSavedRef = React.useRef(options.onSaved);
  onSavedRef.current = options.onSaved;
  // Per pending action: what happened after the user pressed a card button.
  const [actions, setActions] = React.useState<Record<string, ConfirmState>>({});
  const [forms, setForms] = React.useState<Record<string, FormState>>({});
  const [messages, setMessages] = React.useState<AssistantMessage[]>([]);
  const [sending, setSending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const formsRef = React.useRef<Record<string, FormState>>({});
  const conversationId = React.useRef<string | undefined>(undefined);
  const [currentId, setCurrentId] = React.useState<string | undefined>(undefined);
  const [title, setTitle] = React.useState<string | undefined>(undefined);
  const lastSent = React.useRef<{ text: string; options?: SendOptions } | null>(null);
  /** Auto-continues since the user last typed (the server enforces the same cap). */
  const autoContinues = React.useRef(0);
  /** A chat request (typed or auto-continue) is running. */
  const inFlight = React.useRef(false);

  const post = React.useCallback(async (message: string, attachment?: AttachmentInfo) => {
    setError(null);
    inFlight.current = true;
    setSending(true);
    try {
      const res = await apiFetch<ChatResponse>("/api/assistant/chat", {
        method: "POST",
        body: JSON.stringify({
          message,
          conversationId: conversationId.current,
          ...(attachment ? { attachmentIds: [attachment.id] } : {}),
        }),
      });
      conversationId.current = res.conversationId;
      setCurrentId(res.conversationId);
      if (res.title) setTitle(res.title);
      setMessages((prev) => [...prev, { role: "assistant", content: res.reply, ...answerExtras(res) }]);
      onSavedRef.current?.({ conversationId: res.conversationId, ...(res.title ? { title: res.title } : {}) });
    } catch (err) {
      const status = (err as { status?: number })?.status;
      if (status === 404 && conversationId.current) {
        // Deleted elsewhere (another tab or device): the next message starts a new conversation.
        conversationId.current = undefined;
        setCurrentId(undefined);
        setTitle(undefined);
        setError("conversation_gone");
      } else {
        setError((err as { code?: string })?.code ?? "generic");
      }
    } finally {
      inFlight.current = false;
      setSending(false);
    }
  }, []);

  const send = React.useCallback(
    async (text: string, options?: SendOptions) => {
      const message = text.trim();
      if (!message) return;
      lastSent.current = { text: message, options };
      autoContinues.current = 0;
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

  /**
   * Auto-continue after a confirm card ran (spec §2.8): no user bubble, no text sent. The server
   * composes the model's line from the executed pending action. A failure is silent: the card
   * already shows the result, and retry() must not re-send the last typed message for it.
   */
  const continueAfterConfirm = React.useCallback(async (pendingId: string) => {
    const startedIn = conversationId.current;
    // One request at a time: never next to a typed message or another continue.
    if (!startedIn || inFlight.current || autoContinues.current >= MAX_AUTO_CONTINUES) return;
    autoContinues.current += 1;
    inFlight.current = true;
    setSending(true);
    try {
      const res = await apiFetch<ChatResponse>("/api/assistant/chat", {
        method: "POST",
        body: JSON.stringify({ conversationId: startedIn, event: { type: "confirmResult", pendingId } }),
      });
      // The user may have opened another chat meanwhile: the answer belongs to the old one (it is stored there).
      if (conversationId.current !== startedIn) return;
      setMessages((prev) => [...prev, { role: "assistant", content: res.reply, ...answerExtras(res) }]);
      onSavedRef.current?.({ conversationId: res.conversationId });
    } catch (err) {
      // Mostly silent: the card already shows the result. The spent daily budget is still worth saying.
      if ((err as { code?: string })?.code === "token_budget" && conversationId.current === startedIn) setError("token_budget");
    } finally {
      inFlight.current = false;
      setSending(false);
    }
  }, []);

  // The user's click on a confirm card. Goes straight to the confirm endpoint:
  // the model is not involved and cannot do this on the user's behalf.
  const confirm = React.useCallback(async (pendingId: string) => {
    setActions((prev) => ({ ...prev, [pendingId]: { status: "busy" } }));
    let continueNow = false;
    try {
      const res = await apiFetch<{ result?: Record<string, unknown> | null; replayed?: boolean }>("/api/assistant/confirm", {
        method: "POST",
        body: JSON.stringify({ pendingId }),
      });
      setActions((prev) => ({ ...prev, [pendingId]: { status: "done", result: res.result ?? null } }));
      // A replayed confirm (second click on an executed card) already continued once.
      continueNow = res.replayed !== true;
    } catch (err) {
      setActions((prev) => ({ ...prev, [pendingId]: { status: "error", code: (err as { code?: string })?.code ?? "generic" } }));
    }
    if (continueNow) await continueAfterConfirm(pendingId);
  }, [continueAfterConfirm]);

  /**
   * The user pressed "save" on a form card. Goes straight to the form route:
   * no model call, creates a draft. On success the transcript gets the
   * "I filled in the form" bubble and the draft card; on a 422 the card stays
   * editable and shows the server's errors.
   */
  const submitForm = React.useCallback(async (card: FormCardData, values: InvoiceFormValues | PartnerFormValues | ReceiptFormValues) => {
    const formId = card.formId;
    if (formsRef.current[formId]?.status === "busy" || formsRef.current[formId]?.status === "done") return;
    formsRef.current = { ...formsRef.current, [formId]: { status: "busy" } };
    setForms(formsRef.current);
    const settle = (state: FormState) => {
      formsRef.current = { ...formsRef.current, [formId]: state };
      setForms(formsRef.current);
    };
    try {
      const res = await apiFetch<{ conversationId: string; notice?: AssistantNotice; noticeName?: string; cards?: AssistantCard[] }>("/api/assistant/form", {
        method: "POST",
        body: JSON.stringify({ conversationId: conversationId.current, formId, values }),
      });
      setMessages((prev) => [
        ...prev,
        { role: "user", content: "", formSubmit: { formId, values } },
        { role: "assistant", content: "", ...(res.notice ? { notice: res.notice } : {}), ...(res.noticeName ? { noticeName: res.noticeName } : {}), ...(res.cards?.length ? { cards: res.cards } : {}) },
      ]);
      settle({ status: "done" });
    } catch (err) {
      const e = err as { code?: string; status?: number; body?: { errors?: FormError[] } };
      settle(e.status === 422 && Array.isArray(e.body?.errors) ? { status: "error", errors: e.body!.errors } : { status: "error", code: e.code ?? "generic" });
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

  /** Loads a saved chat into the transcript; later messages continue it. */
  const open = React.useCallback(async (id: string) => {
    setError(null);
    setActions({});
    formsRef.current = {};
    setForms({});
    lastSent.current = null;
    autoContinues.current = 0;
    try {
      const res = await apiFetch<{
        conversation: { id: string; title: string | null; pending?: Record<string, string>; messages: { role: "user" | "assistant"; content: string; ui: StoredUi | null }[] };
      }>(`/api/assistant/conversations/${encodeURIComponent(id)}`);
      conversationId.current = res.conversation.id;
      setCurrentId(res.conversation.id);
      setTitle(res.conversation.title ?? undefined);
      // Confirm cards keep live buttons only while their action is still pending and unexpired.
      const restored: Record<string, ConfirmState> = {};
      for (const m of res.conversation.messages) {
        for (const card of m.ui?.cards ?? []) {
          if (card.type !== "confirm") continue;
          const state = res.conversation.pending?.[card.pendingId];
          if (state === "pending") continue;
          restored[card.pendingId] =
            state === "confirmed" ? { status: "done", result: null } : state === "cancelled" ? { status: "cancelled" } : { status: "error", code: state === "expired" ? "expired" : "not_pending" };
        }
      }
      setActions(restored);
      // A submission claim with no result after it (the request died) is not shown: the form stays live.
      const stored = res.conversation.messages;
      const finished = (i: number) => stored.slice(i + 1).some((n) => n.role === "assistant" && FORM_RESULT_NOTICES.includes(n.ui?.notice as AssistantNotice) && (n.ui as { formId?: string }).formId === stored[i].ui?.formSubmit?.formId);
      setMessages(
        stored
          .filter((m, i) => !(m.role === "user" && m.ui?.formSubmit && !finished(i)))
          // Server-composed auto-continue lines are not the user's words: no bubble.
          .filter((m) => !(m.role === "user" && isEventLine(m.content)))
          .map((m) => ({
            role: m.role,
            content: m.content,
            ...(m.role === "assistant" ? answerExtras(m.ui) : {}),
            ...(m.role === "user" && m.ui?.formSubmit ? { formSubmit: m.ui.formSubmit } : {}),
          })),
      );
    } catch (err) {
      conversationId.current = undefined;
      setCurrentId(undefined);
      setTitle(undefined);
      setMessages([]);
      setError((err as { status?: number })?.status === 404 ? "conversation_gone" : ((err as { code?: string })?.code ?? "generic"));
    }
  }, []);

  const reset = React.useCallback(() => {
    setActions({});
    formsRef.current = {};
    setForms({});
    setCurrentId(undefined);
    setTitle(undefined);
    conversationId.current = undefined;
    lastSent.current = null;
    autoContinues.current = 0;
    setMessages([]);
    setError(null);
  }, []);

  return { messages, sending, error, send, retry, uploadAttachment, showSecureForm, reset, open, conversationId: currentId, title, actions, confirm, cancel, forms, submitForm };
}
