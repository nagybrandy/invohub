// lib/assistant/form-submit.ts
// POST /api/assistant/form, as a function. The user pressed "send" on an
// invoice form card: no model call, a DRAFT only (status forced; there is no
// numbering, e-mail or NAV field on this path), and the same validator the card
// used. Enforced here, not in the route:
//   ownership   - the conversation is looked up with (id, account, actor); the
//                 form must be a card the SERVER stored in it; a saved partner
//                 and the draft being updated are re-read for this account, and
//                 the draft id comes from the stored card, never from the client.
//   idempotency - the submission is CLAIMED by inserting a message whose primary
//                 key derives from formId; a second submit finds the earlier
//                 result (or loses the claim) and creates nothing.
import type { AssistantCard, DraftCardData, FormCardData, InvoiceFormValues } from "@/lib/assistant/cards";
import {
  invoiceFormContext,
  strictParseInvoiceFormValues,
  validateInvoiceForm,
  vatCodeToLine,
  type FormError,
} from "@/lib/assistant/forms/invoice-form";
import { redactSecrets } from "@/lib/assistant/secret-guard";
import { appendMessages, claimFormSubmission, getConversation, logAction, releaseFormSubmission } from "@/lib/assistant/store";
import { draftCard } from "@/lib/assistant/tools/draft-shared";
import { getClientById } from "@/lib/clients/service";
import { getCompanyByUserId } from "@/lib/companies/service";
import { createInvoiceFromPayload, updateDraftInvoiceFromPayload, type ExternalInvoiceInput } from "@/lib/invoices/create-from-payload";
import { getInvoiceById } from "@/lib/invoices/service";

export type FormSubmitInput = {
  userId: string;
  actorId?: string;
  conversationId: string;
  formId: string;
  /** Untrusted client JSON. */
  values: unknown;
};

export type FormSubmitResult =
  | { ok: true; duplicate: boolean; notice: "formDraftCreated"; cards: AssistantCard[]; invoiceId: string }
  | { ok: false; code: "not_found" | "in_progress" }
  | { ok: false; code: "invalid"; errors: FormError[] };

const claimId = (formId: string) => formId;

function findForm(messages: { ui: Record<string, unknown> | null }[], formId: string): FormCardData | null {
  for (const m of messages) {
    const cards = (m.ui?.cards ?? []) as AssistantCard[];
    const hit = cards.find((c): c is FormCardData => c.type === "form" && c.formId === formId);
    if (hit) return hit;
  }
  return null;
}

/** The earlier outcome of this form: not claimed / claimed but unfinished / finished with a draft card. */
function earlierOutcome(messages: { role: string; ui: Record<string, unknown> | null }[], formId: string): "none" | "pending" | DraftCardData {
  const at = messages.findIndex((m) => (m.ui?.formSubmit as { formId?: string } | undefined)?.formId === formId);
  if (at < 0) return "none";
  for (const m of messages.slice(at + 1)) {
    const card = ((m.ui?.cards ?? []) as AssistantCard[]).find((c): c is DraftCardData => c.type === "draft");
    if (m.role === "assistant" && card) return card;
  }
  return "pending";
}

/** The line the MODEL reads on its next turn (server-composed from the validated values). */
function submissionLine(v: InvoiceFormValues): string {
  const partner = v.partner.mode === "saved" || v.partner.mode === "new" ? v.partner.name : "";
  const summary = {
    partner,
    lines: v.lineItems.map((l) => ({ description: l.description.trim(), quantity: l.quantity, unit: l.unit, unitPrice: l.unitPrice, vat: l.vat })),
    issueDate: v.issueDate,
    dueDate: v.dueDate,
    paymentMethod: v.paymentMethod,
    currency: v.currency,
  };
  return redactSecrets(`[form invoiceDraft submitted] ${JSON.stringify(summary)}`);
}

export async function submitInvoiceForm(input: FormSubmitInput): Promise<FormSubmitResult> {
  const { userId, actorId, conversationId, formId } = input;
  const conversation = await getConversation(conversationId, userId, actorId);
  if (!conversation) return { ok: false, code: "not_found" };
  const form = findForm(conversation.messages, formId);
  if (!form) return { ok: false, code: "not_found" };

  const earlier = earlierOutcome(conversation.messages, formId);
  if (earlier !== "none") {
    return earlier === "pending"
      ? { ok: false, code: "in_progress" }
      : { ok: true, duplicate: true, notice: "formDraftCreated", cards: [earlier], invoiceId: earlier.id };
  }

  const parsed = strictParseInvoiceFormValues(input.values);
  if (!parsed.ok) return { ok: false, code: "invalid", errors: [{ path: "", code: "invalid" }] };
  const values = parsed.value;

  const company = await getCompanyByUserId(userId);
  const options = { ...invoiceFormContext(company), currencies: form.options.currencies };
  const errors = validateInvoiceForm(values, options);
  if (errors.length > 0) return { ok: false, code: "invalid", errors };

  // Ownership: the saved partner, and (update mode) the draft named on the stored card.
  const p = values.partner;
  let partnerFields: Pick<ExternalInvoiceInput, "clientName" | "clientTaxNumber" | "clientZipCode" | "clientCity" | "clientAddress" | "clientCountry" | "clientEuVatNumber">;
  if (p.mode === "saved") {
    const client = await getClientById(userId, p.clientId);
    if (!client) return { ok: false, code: "invalid", errors: [{ path: "partner", code: "notFound" }] };
    partnerFields = {
      clientName: client.name,
      clientTaxNumber: client.taxNumber,
      clientZipCode: client.zipCode,
      clientCity: client.city,
      clientAddress: client.address,
      clientCountry: client.country,
      clientEuVatNumber: client.euVatNumber,
    };
  } else if (p.mode === "new") {
    const company_ = p.clientType === "company";
    partnerFields = {
      clientName: p.name.trim(),
      // A private person has no tax number on the invoice, whatever the client sent.
      clientTaxNumber: company_ ? p.taxNumber?.trim() : undefined,
      clientZipCode: p.zipCode?.trim() || undefined,
      clientCity: p.city?.trim() || undefined,
      clientAddress: p.address?.trim() || undefined,
      clientCountry: (p.country?.trim() || "HU").toUpperCase(),
    };
  } else {
    return { ok: false, code: "invalid", errors: [{ path: "partner", code: "required" }] };
  }
  if (form.mode === "update") {
    const draft = form.draftId ? await getInvoiceById(userId, form.draftId) : null;
    if (!draft || draft.status !== "draft") return { ok: false, code: "invalid", errors: [{ path: "draft", code: "notDraft" }] };
  }

  // Claim BEFORE writing anything: a repeat or a parallel submit stops here.
  const claimed = await claimFormSubmission({
    id: claimId(formId),
    conversationId,
    formId,
    content: submissionLine(values),
    ui: { formSubmit: { formId, values } },
  });
  if (!claimed) {
    const again = await getConversation(conversationId, userId, actorId);
    const outcome = again ? earlierOutcome(again.messages, formId) : "pending";
    return typeof outcome === "object"
      ? { ok: true, duplicate: true, notice: "formDraftCreated", cards: [outcome], invoiceId: outcome.id }
      : { ok: false, code: "in_progress" };
  }

  const body: ExternalInvoiceInput = {
    documentType: form.documentType,
    status: "draft",
    ...partnerFields,
    issueDate: values.issueDate,
    dueDate: values.dueDate,
    currency: values.currency as ExternalInvoiceInput["currency"],
    paymentMethod: values.paymentMethod,
    lineItems: values.lineItems.map((l) => ({
      description: l.description.trim(),
      quantity: l.quantity as number,
      unitPrice: l.unitPrice as number,
      ...vatCodeToLine(l.vat!),
      ...(l.unit.trim() ? { unit: l.unit.trim() } : {}),
    })),
  };

  let invoice;
  try {
    if (form.mode === "update") {
      const result = await updateDraftInvoiceFromPayload(userId, form.draftId!, body);
      if (!result.ok) {
        await releaseFormSubmission(claimId(formId));
        return { ok: false, code: "invalid", errors: [{ path: "draft", code: result.reason === "validation" ? "rejected" : result.reason }] };
      }
      invoice = result.invoice;
    } else {
      invoice = await createInvoiceFromPayload(userId, body);
    }
  } catch (error) {
    // Nothing was saved: free the form so the user can press the button again.
    await releaseFormSubmission(claimId(formId));
    const message = error instanceof Error ? error.message : "";
    if (/must be|is required|required\./.test(message)) return { ok: false, code: "invalid", errors: [{ path: "", code: "rejected" }] };
    throw error;
  }

  const card = draftCard(invoice);
  await appendMessages(
    conversationId,
    [{ role: "assistant", content: `Draft saved, id=${invoice.id}, NOT issued.` }],
    undefined,
    { cards: [card], notice: "formDraftCreated" },
  );
  await logAction({
    conversationId,
    userId,
    actorId,
    tool: "form:invoiceDraft",
    level: "draft",
    input: { formId, mode: form.mode },
    outcome: "ok",
    result: { invoiceId: invoice.id },
  });
  return { ok: true, duplicate: false, notice: "formDraftCreated", cards: [card], invoiceId: invoice.id };
}
