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

export type AssistantCard = DraftCardData | ChoiceCardData;

/** Narrow check used when lifting `card` out of a tool result. */
export function isAssistantCard(value: unknown): value is AssistantCard {
  const t = (value as { type?: unknown } | null)?.type;
  return t === "draft" || t === "choice";
}
