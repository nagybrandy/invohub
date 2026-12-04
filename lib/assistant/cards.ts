// lib/assistant/cards.ts
// UI cards the SERVER attaches to a reply (built by tools from resolved data,
// never by the model). Shared by the API and the chat panel; no DB imports.
export type DraftCardData = {
  type: "draft";
  id: string;
  documentType: "invoice" | "proforma" | "advance";
  clientName: string;
  currency: string;
  gross: number;
  dueDate: string;
  lineCount: number;
};

export type ChoiceOption = { id: string; label: string; detail?: string };

export type ChoiceCardData = {
  type: "choice";
  kind: "partner" | "product";
  options: ChoiceOption[];
};

export type ConfirmAction = "issue" | "send" | "storno" | "paid" | "receipt";

/**
 * "Do you really want this?" card for an irreversible action the assistant
 * only PREPARED. `pendingId` refers to a server-side assistant_pending_action;
 * only the user's click on the card (POST /api/assistant/confirm) runs it.
 */
export type ConfirmCardData = {
  type: "confirm";
  pendingId: string;
  action: ConfirmAction;
  expiresAt: string;
  summary: {
    documentType?: string;
    /** Invoice number; absent for a draft that gets its number on issue. */
    number?: string;
    clientName?: string;
    gross?: number;
    currency?: string;
    dueDate?: string;
    recipients?: string[];
    paidAmount?: number;
    /** Whether the existing flow will report this to NAV, and in which mode. */
    willSubmitToNav: boolean;
    navMode?: string;
  };
};

export type AssistantCard = DraftCardData | ChoiceCardData | ConfirmCardData;

/** Narrow check used when lifting `card` out of a tool result. */
export function isAssistantCard(value: unknown): value is AssistantCard {
  const t = (value as { type?: unknown } | null)?.type;
  return t === "draft" || t === "choice" || t === "confirm";
}
