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
//                 result (or loses the claim) and creates nothing. On create the
//                 draft id is PLANNED on the claim before the draft is written, so
//                 after a crash between "draft saved" and "claim completed" the
//                 stale claim finds that draft instead of creating a second one, and
//                 a re-claim reuses the id (a late original then upserts the same row).
import type { AssistantCard, ConfirmCardData, DraftCardData, FormCardData, InvoiceFormCardData, InvoiceFormValues, PartnerFormValues, ReceiptFormValues } from "@/lib/assistant/cards";
import {
  invoiceFormContext,
  strictParseInvoiceFormValues,
  validateInvoiceForm,
  vatCodeToLine,
  type FormError,
} from "@/lib/assistant/forms/invoice-form";
import { partnerSummaryFields, strictParsePartnerFormValues, validatePartnerForm } from "@/lib/assistant/forms/partner-form";
import { receiptSummary, strictParseReceiptFormValues, validateReceiptForm } from "@/lib/assistant/forms/receipt-form";
import { getPendingAction } from "@/lib/assistant/pending";
import { redactSecrets } from "@/lib/assistant/secret-guard";
import {
  appendMessages,
  claimFormSubmission,
  completeFormSubmission,
  FORM_CLAIM_STALE_MS,
  getConversation,
  logAction,
  releaseFormSubmission,
  reopenFormSubmission,
} from "@/lib/assistant/store";
import { draftCard } from "@/lib/assistant/tools/draft-shared";
import { createReceiptTool } from "@/lib/assistant/tools/confirm-tools";
import { createPartnerTool } from "@/lib/assistant/tools/partner-tool";
import { getClientById } from "@/lib/clients/service";
import { buyerHasTaxNumber } from "@/lib/invoices/vat-choices";
import { getCompanyByUserId } from "@/lib/companies/service";
import { createInvoiceFromPayload, updateDraftInvoiceFromPayload, type ExternalInvoiceInput } from "@/lib/invoices/create-from-payload";
import { getInvoiceById } from "@/lib/invoices/service";
import { createId } from "@/lib/id";

export type FormSubmitInput = {
  userId: string;
  actorId?: string;
  /** The signed-in person's role (the partner form runs create_partner under the chat's own rule). */
  role?: string;
  conversationId: string;
  formId: string;
  /** Untrusted client JSON. */
  values: unknown;
};

export type PartnerFormNotice = "formPartnerReady" | "formPartnerExists";
export type ReceiptFormNotice = "formReceiptReady";
export type ConfirmFormNotice = PartnerFormNotice | ReceiptFormNotice;

export type FormSubmitResult =
  | { ok: true; duplicate: boolean; notice: "formDraftCreated"; cards: AssistantCard[]; invoiceId: string }
  | { ok: true; duplicate: boolean; notice: ConfirmFormNotice; cards: AssistantCard[]; noticeName?: string }
  | { ok: false; code: "not_found" | "in_progress" }
  | { ok: false; code: "invalid"; errors: FormError[] };

type StoredMsg = { role: string; ui: Record<string, unknown> | null; createdAt: Date };

/** The form card the SERVER stored in this conversation under `formId` (any kind). */
function findForm(messages: StoredMsg[], formId: string): FormCardData | null {
  for (const m of messages) {
    const cards = (m.ui?.cards ?? []) as AssistantCard[];
    const hit = cards.find((c): c is FormCardData => c.type === "form" && c.formId === formId);
    if (hit) return hit;
  }
  return null;
}

type Earlier = { kind: "none" } | { kind: "pending"; since: Date; draftId?: string } | { kind: "done"; invoiceId?: string; card?: DraftCardData };

/**
 * The earlier outcome of this form. The claim message carries formSubmit (and the
 * invoiceId once the draft exists); the result message carries the same formId, so
 * several forms in one chat never get each other's draft.
 */
function earlierOutcome(messages: StoredMsg[], formId: string): Earlier {
  const claim = messages.find((m) => (m.ui?.formSubmit as { formId?: string } | undefined)?.formId === formId);
  if (!claim) return { kind: "none" };
  const result = messages.find((m) => m.role === "assistant" && m.ui?.formId === formId);
  const card = ((result?.ui?.cards ?? []) as AssistantCard[]).find((c): c is DraftCardData => c.type === "draft");
  const invoiceId = (claim.ui?.formSubmit as { invoiceId?: string }).invoiceId ?? card?.id;
  if (card || invoiceId) return { kind: "done", invoiceId, card };
  const draftId = (claim.ui?.formSubmit as { draftId?: unknown }).draftId;
  return { kind: "pending", since: claim.createdAt, draftId: typeof draftId === "string" ? draftId : undefined };
}

/** The line the MODEL reads on its next turn (server-composed; the buyer name is the stored one, not client text). */
function submissionLine(v: InvoiceFormValues, partnerName: string): string {
  const summary = {
    partner: partnerName,
    lines: v.lineItems.map((l) => ({ description: l.description.trim(), quantity: l.quantity, unit: l.unit, unitPrice: l.unitPrice, vat: l.vat })),
    issueDate: v.issueDate,
    dueDate: v.dueDate,
    paymentMethod: v.paymentMethod,
    currency: v.currency,
  };
  return redactSecrets(`[form invoiceDraft submitted] ${JSON.stringify(summary)}`);
}

async function duplicateResult(userId: string, conversationId: string, formId: string, earlier: Extract<Earlier, { kind: "done" }>): Promise<FormSubmitResult> {
  let card = earlier.card;
  let repaired = false;
  if (!card && earlier.invoiceId) {
    // The draft exists but its result message never got written: rebuild the card and write it now.
    const invoice = await getInvoiceById(userId, earlier.invoiceId);
    if (!invoice) return { ok: false, code: "not_found" };
    card = draftCard(invoice);
    repaired = true;
  }
  if (!card) return { ok: false, code: "not_found" };
  if (repaired) {
    try {
      await appendMessages(conversationId, [{ role: "assistant", content: `Draft saved, id=${card.id}, NOT issued.` }], undefined, { formId, cards: [card], notice: "formDraftCreated" });
    } catch (error) {
      console.error("[assistant form] result message failed", error instanceof Error ? error.message : "error");
    }
  }
  return { ok: true, duplicate: true, notice: "formDraftCreated", cards: [card], invoiceId: card.id };
}

type LoadedConversation = NonNullable<Awaited<ReturnType<typeof getConversation>>>;

/**
 * POST /api/assistant/form: looks the form up in the account's own conversation and
 * hands it to the handler of its kind. The kind comes from the stored card, never from the client.
 */
export async function submitAssistantForm(input: FormSubmitInput): Promise<FormSubmitResult> {
  const conversation = await getConversation(input.conversationId, input.userId, input.actorId);
  if (!conversation) return { ok: false, code: "not_found" };
  const form = findForm(conversation.messages, input.formId);
  if (!form) return { ok: false, code: "not_found" };
  if (form.kind === "partner") return runPartnerForm(input, conversation);
  if (form.kind === "receipt") return runReceiptForm(input, conversation);
  return runInvoiceForm(input, conversation, form);
}

export async function submitInvoiceForm(input: FormSubmitInput): Promise<FormSubmitResult> {
  const conversation = await getConversation(input.conversationId, input.userId, input.actorId);
  if (!conversation) return { ok: false, code: "not_found" };
  const form = findForm(conversation.messages, input.formId);
  if (!form || form.kind !== "invoiceDraft") return { ok: false, code: "not_found" };
  return runInvoiceForm(input, conversation, form);
}

async function runInvoiceForm(input: FormSubmitInput, conversation: LoadedConversation, form: InvoiceFormCardData): Promise<FormSubmitResult> {
  const { userId, actorId, conversationId, formId } = input;

  const earlier = earlierOutcome(conversation.messages, formId);
  if (earlier.kind === "done") return duplicateResult(userId, conversationId, formId, earlier);
  // A fresh unfinished claim is a submit still running; a stale one is re-claimed below.
  if (earlier.kind === "pending" && Date.now() - earlier.since.getTime() < FORM_CLAIM_STALE_MS) return { ok: false, code: "in_progress" };
  // A stale claim whose planned draft exists: the request died after saving it. Finish the bookkeeping, create nothing.
  if (earlier.kind === "pending" && earlier.draftId && form.mode !== "update") {
    const existing = await getInvoiceById(userId, earlier.draftId);
    if (existing) {
      try {
        await completeFormSubmission(formId, existing.id);
      } catch (error) {
        console.error("[assistant form] claim completion failed", error instanceof Error ? error.message : "error");
      }
      return duplicateResult(userId, conversationId, formId, { kind: "done", invoiceId: existing.id });
    }
  }

  const parsed = strictParseInvoiceFormValues(input.values);
  if (!parsed.ok) return { ok: false, code: "invalid", errors: [{ path: "", code: "invalid" }] };
  const values = parsed.value;

  const company = await getCompanyByUserId(userId);
  const options = { ...invoiceFormContext(company), currencies: form.options.currencies };
  const errors = validateInvoiceForm(values, options);
  if (errors.length > 0) return { ok: false, code: "invalid", errors };

  // Every buyer field is sent explicitly ("" = none): updateDraftInvoiceFromPayload keeps the OLD
  // value for an undefined field, which would leave a previous company's tax number on a private buyer.
  const p = values.partner;
  let buyer: Required<Pick<ExternalInvoiceInput, "clientName" | "clientTaxNumber" | "clientZipCode" | "clientCity" | "clientAddress" | "clientCountry" | "clientEuVatNumber">> & { clientId: string | null };
  if (p.mode === "saved") {
    const client = await getClientById(userId, p.clientId);
    if (!client) return { ok: false, code: "invalid", errors: [{ path: "partner", code: "notFound" }] };
    buyer = {
      clientId: client.id,
      clientName: client.name,
      clientTaxNumber: client.taxNumber ?? "",
      clientZipCode: client.zipCode ?? "",
      clientCity: client.city ?? "",
      clientAddress: client.address ?? "",
      clientCountry: client.country ?? "",
      clientEuVatNumber: client.euVatNumber ?? "",
    };
  } else if (p.mode === "new") {
    const country = (p.country?.trim() || "HU").toUpperCase();
    const isCompany = p.clientType === "company";
    buyer = {
      clientId: null,
      clientName: p.name.trim(),
      // A private person has no tax data on the invoice, whatever the client sent.
      clientTaxNumber: isCompany && country === "HU" ? (p.taxNumber ?? "").trim() : "",
      clientEuVatNumber: isCompany && country !== "HU" ? (p.euVatNumber ?? "").replace(/\s/g, "").toUpperCase() : "",
      clientZipCode: (p.zipCode ?? "").trim(),
      clientCity: (p.city ?? "").trim(),
      clientAddress: (p.address ?? "").trim(),
      clientCountry: country,
    };
  } else {
    return { ok: false, code: "invalid", errors: [{ path: "partner", code: "required" }] };
  }
  // Reverse charge needs a buyer with a tax number — for a saved partner only its stored record tells.
  if (p.mode === "saved" && !buyerHasTaxNumber({ taxNumber: buyer.clientTaxNumber })) {
    const vatErrors = validateInvoiceForm(values, options, { buyerHasTaxNumber: false });
    if (vatErrors.length > 0) return { ok: false, code: "invalid", errors: vatErrors };
  }
  if (form.mode === "update") {
    const draft = form.draftId ? await getInvoiceById(userId, form.draftId) : null;
    if (!draft || draft.status !== "draft") return { ok: false, code: "invalid", errors: [{ path: "draft", code: "notDraft" }] };
  }

  const create = form.mode !== "update";
  // The draft id is fixed on the claim before the draft exists; a re-claim keeps the dead request's id.
  const plannedId = create ? (earlier.kind === "pending" && earlier.draftId) || createId() : undefined;

  // Claim BEFORE writing anything: a repeat or a parallel submit stops here.
  const claimed = await claimFormSubmission({
    conversationId,
    formId,
    content: submissionLine(values, buyer.clientName),
    ui: { formSubmit: { formId, values, ...(plannedId ? { draftId: plannedId } : {}) } },
  });
  if (!claimed) {
    const again = await getConversation(conversationId, userId, actorId);
    const outcome = again ? earlierOutcome(again.messages, formId) : ({ kind: "pending", since: new Date() } as Earlier);
    return outcome.kind === "done" ? duplicateResult(userId, conversationId, formId, outcome) : { ok: false, code: "in_progress" };
  }

  // On create an empty buyer field is simply left out; on update it must overwrite.
  const f = (v: string) => (create && v === "" ? undefined : v);
  const body: ExternalInvoiceInput = {
    documentType: form.documentType,
    status: "draft",
    clientId: buyer.clientId,
    clientName: buyer.clientName,
    clientTaxNumber: f(buyer.clientTaxNumber),
    clientEuVatNumber: f(buyer.clientEuVatNumber),
    clientZipCode: f(buyer.clientZipCode),
    clientCity: f(buyer.clientCity),
    clientAddress: f(buyer.clientAddress),
    clientCountry: f(buyer.clientCountry),
    issueDate: values.issueDate,
    dueDate: values.dueDate,
    currency: values.currency as ExternalInvoiceInput["currency"],
    paymentMethod: values.paymentMethod,
    lineItems: values.lineItems.map((l) => ({
      description: l.description.trim(),
      quantity: l.quantity as number,
      unitPrice: l.unitPrice as number,
      ...vatCodeToLine(l.vat!, l.tamActivity),
      ...(l.unit.trim() ? { unit: l.unit.trim() } : {}),
    })),
  };

  let invoice;
  try {
    if (form.mode === "update") {
      const result = await updateDraftInvoiceFromPayload(userId, form.draftId!, body);
      if (!result.ok) {
        await releaseFormSubmission(formId);
        return { ok: false, code: "invalid", errors: [{ path: "draft", code: result.reason === "validation" ? "rejected" : result.reason }] };
      }
      invoice = result.invoice;
    } else {
      invoice = await createInvoiceFromPayload(userId, body, { id: plannedId });
    }
  } catch (error) {
    // A planned draft that exists now was written by a parallel (re-)claim of this form: that is the result.
    const winner = plannedId ? await getInvoiceById(userId, plannedId).catch(() => null) : null;
    if (winner) return duplicateResult(userId, conversationId, formId, { kind: "done", invoiceId: winner.id });
    // Nothing was saved: free the form so the user can press the button again.
    await releaseFormSubmission(formId);
    const message = error instanceof Error ? error.message : "";
    if (/must be|is required|required\./.test(message)) return { ok: false, code: "invalid", errors: [{ path: "draft", code: "rejected" }] };
    throw error;
  }

  const card = draftCard(invoice);
  // From here the draft exists: nothing below may turn the answer into a failure.
  try {
    await completeFormSubmission(formId, invoice.id);
    await appendMessages(conversationId, [{ role: "assistant", content: `Draft saved, id=${invoice.id}, NOT issued.` }], undefined, {
      formId,
      cards: [card],
      notice: "formDraftCreated",
    });
  } catch (error) {
    console.error("[assistant form] result bookkeeping failed", error instanceof Error ? error.message : "error");
  }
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

// ---------------------------------------------------------------------------
// Confirm-tool forms (partner, receipt): validate, claim, then run the confirm-level
// tool's own execute with the chat's ToolContext. That only PREPARES the usual confirm
// card; the action happens when the user clicks it (POST /api/assistant/confirm),
// never here. One runner, parameterised by a spec per kind.
// ---------------------------------------------------------------------------

/** Marker recorded on the claim (formSubmit.resultRef) when the tool reported that the thing already exists. */
const EXISTS_REF = "exists";

type ToolOutcome = { status?: string; card?: AssistantCard; partner?: { name?: string } };

type ConfirmFormSpec<V> = {
  /** The notice of a prepared confirm card, and (partner only) of an "already exists" answer. */
  readyNotice: ConfirmFormNotice;
  existsNotice?: ConfirmFormNotice;
  /** What the model reads on its next turn for each outcome (server-composed). */
  readyContent: string;
  logTool: string;
  tool: { parse?: (raw: unknown) => { ok: true; value: unknown } | { ok: false; error?: string }; execute: (input: never, ctx: never) => Promise<unknown> };
  strictParse: (raw: unknown) => { ok: true; value: V } | { ok: false };
  validate: (values: V) => FormError[];
  /** The tool input a validated form means. */
  toolInput: (values: V) => Record<string, unknown>;
  submissionLine: (input: Record<string, unknown>) => string;
  /** The confirm card of a stored pending action (rebuild after a lost result message). */
  rebuildCard: (row: { id: string; expiresAt: Date; input: unknown }) => ConfirmCardData;
  /** The stored name an "already exists" answer talks about. */
  existingName?: (outcome: ToolOutcome) => string | undefined;
};

/** Result message of this form, if one was written (the LATEST one: a re-prepared form has two). */
function earlierFormResult(messages: StoredMsg[], formId: string, notices: string[]): Extract<FormSubmitResult, { ok: true }> | null {
  const result = [...messages].reverse().find((m) => m.role === "assistant" && m.ui?.formId === formId);
  const notice = result?.ui?.notice;
  if (!result || typeof notice !== "string" || !notices.includes(notice)) return null;
  const noticeName = typeof result.ui?.noticeName === "string" ? result.ui.noticeName : undefined;
  return { ok: true, duplicate: true, notice: notice as ConfirmFormNotice, cards: (result.ui?.cards ?? []) as AssistantCard[], ...(noticeName ? { noticeName } : {}) } as Extract<FormSubmitResult, { ok: true }>;
}

/** The claim message of this form, with what it recorded. */
function formClaim(messages: StoredMsg[], formId: string) {
  const claim = messages.find((m) => (m.ui?.formSubmit as { formId?: string } | undefined)?.formId === formId);
  if (!claim) return null;
  // Claims written before resultRef existed kept the pending id under invoiceId.
  const fs = claim.ui?.formSubmit as { resultRef?: unknown; invoiceId?: unknown; values?: { name?: unknown } };
  const ref = fs.resultRef ?? fs.invoiceId;
  return {
    since: claim.createdAt,
    resultRef: typeof ref === "string" ? ref : undefined,
    name: typeof fs.values?.name === "string" ? fs.values.name.trim() : undefined,
  };
}

/** The stored pending action expired without being confirmed (status expired, or still pending past its time). */
async function pendingRanOut(ref: string, userId: string): Promise<boolean> {
  if (ref === EXISTS_REF) return false;
  const row = await getPendingAction(ref, userId).catch(() => null);
  return !!row && (row.status === "expired" || (row.status === "pending" && row.expiresAt.getTime() <= Date.now()));
}

const cardExpired = (card: AssistantCard | undefined) => card?.type === "confirm" && Date.parse(card.expiresAt) <= Date.now();

/**
 * A completed claim without a usable result message (the message write failed): rebuild the
 * answer from what the claim recorded. null = the earlier pending action expired, prepare again.
 */
async function rebuildFormResult<V>(spec: ConfirmFormSpec<V>, userId: string, conversationId: string, formId: string, ref: string, name: string | undefined): Promise<Extract<FormSubmitResult, { ok: true }> | null> {
  let result: Extract<FormSubmitResult, { ok: true }>;
  let content: string;
  if (ref === EXISTS_REF && spec.existsNotice) {
    result = { ok: true, duplicate: true, notice: spec.existsNotice, cards: [], ...(name ? { noticeName: name } : {}) } as Extract<FormSubmitResult, { ok: true }>;
    content = `Partner already exists${name ? `: ${name}` : ""}. Nothing was created.`;
  } else {
    const row = await getPendingAction(ref, userId).catch(() => null);
    // Not found: the earlier outcome is all there is; nothing is created again.
    if (!row) return { ok: true, duplicate: true, notice: spec.readyNotice, cards: [] } as Extract<FormSubmitResult, { ok: true }>;
    if (row.status === "expired" || (row.status === "pending" && row.expiresAt.getTime() <= Date.now())) return null;
    result = { ok: true, duplicate: true, notice: spec.readyNotice, cards: [spec.rebuildCard(row)] } as Extract<FormSubmitResult, { ok: true }>;
    content = spec.readyContent;
  }
  try {
    await appendMessages(conversationId, [{ role: "assistant", content }], undefined, {
      formId,
      cards: result.cards,
      notice: result.notice,
      ...(spec.existsNotice && result.notice === spec.existsNotice && result.noticeName ? { noticeName: result.noticeName } : {}),
    });
  } catch (error) {
    console.error("[assistant form] result message repair failed", error instanceof Error ? error.message : "error");
  }
  return result;
}

async function runConfirmForm<V>(spec: ConfirmFormSpec<V>, input: FormSubmitInput, conversation: LoadedConversation): Promise<FormSubmitResult> {
  const { userId, actorId, conversationId, formId } = input;
  const notices = [spec.readyNotice, ...(spec.existsNotice ? [spec.existsNotice] : [])];
  const claim = formClaim(conversation.messages, formId);
  const done = earlierFormResult(conversation.messages, formId, notices);
  // The confirm card of an earlier submit may have expired: then the form is prepared again.
  let reopen: string | undefined;
  if (done && !cardExpired(done.cards[0])) return done;
  if (done) {
    // Only a pending action that really ran out may be prepared again: a confirmed (or
    // cancelled, executing ...) one keeps its result, so an old card never leads to a second save.
    if (!claim?.resultRef || !(await pendingRanOut(claim.resultRef, userId))) return done;
    reopen = claim.resultRef;
  }
  else if (claim?.resultRef) {
    // Completed, but the result message is missing: rebuild it from the marker, never run execute again.
    const rebuilt = await rebuildFormResult(spec, userId, conversationId, formId, claim.resultRef, claim.name);
    if (rebuilt) return rebuilt;
    reopen = claim.resultRef;
  } else if (claim && Date.now() - claim.since.getTime() < FORM_CLAIM_STALE_MS) {
    // A fresh claim without an outcome is a submit still running; a stale one is re-claimed below.
    return { ok: false, code: "in_progress" };
  }

  const parsed = spec.strictParse(input.values);
  if (!parsed.ok) return { ok: false, code: "invalid", errors: [{ path: "", code: "invalid" }] };
  const values = parsed.value;
  const errors = spec.validate(values);
  if (errors.length > 0) return { ok: false, code: "invalid", errors };

  const toolInput = spec.toolInput(values);
  const checked = spec.tool.parse ? spec.tool.parse(toolInput) : { ok: true as const, value: toolInput };
  if (!checked.ok) return { ok: false, code: "invalid", errors: [{ path: "", code: "invalid" }] };

  // Prepare again after an expired card: drop only the completed claim we saw (a parallel re-submit's new claim stays).
  if (reopen) await reopenFormSubmission(formId, reopen);

  // Claim BEFORE preparing anything: a repeat or a parallel submit stops here.
  const claimed = await claimFormSubmission({
    conversationId,
    formId,
    content: spec.submissionLine(toolInput),
    ui: { formSubmit: { formId, values } },
  });
  if (!claimed) {
    const again = await getConversation(conversationId, userId, actorId);
    const winner = again && earlierFormResult(again.messages, formId, notices);
    return winner && !cardExpired(winner.cards[0]) ? winner : { ok: false, code: "in_progress" };
  }

  let outcome: ToolOutcome;
  try {
    // Same context the chat builds (chat+api): the account, the actor, the role.
    outcome = (await spec.tool.execute(checked.value as never, { userId, actorId, role: input.role, conversationId, userTexts: [] } as never)) as ToolOutcome;
  } catch (error) {
    await releaseFormSubmission(formId);
    throw error;
  }

  let notice: ConfirmFormNotice;
  let cards: AssistantCard[] = [];
  let noticeName: string | undefined;
  let content: string;
  if (outcome.status === "awaiting_confirmation" && outcome.card?.type === "confirm") {
    notice = spec.readyNotice;
    cards = [outcome.card];
    content = spec.readyContent;
  } else if (outcome.status === "already_exists" && spec.existsNotice) {
    notice = spec.existsNotice;
    noticeName = spec.existingName?.(outcome);
    content = `Partner already exists${noticeName ? `: ${noticeName}` : ""}. Nothing was created.`;
  } else {
    // not_allowed, invalid (the tool's own input check), a form again, an error: nothing was prepared, free the form.
    await releaseFormSubmission(formId);
    return { ok: false, code: "invalid", errors: [{ path: "", code: outcome.status === "not_allowed" ? "forbidden" : "rejected" }] };
  }

  // Nothing is created either way: bookkeeping failures must not turn the answer into one.
  // The outcome goes on the claim FIRST, so a failing result message can never lead to a second pending action.
  try {
    await completeFormSubmission(formId, cards[0]?.type === "confirm" ? cards[0].pendingId : EXISTS_REF, "resultRef");
  } catch (error) {
    console.error("[assistant form] claim completion failed", error instanceof Error ? error.message : "error");
  }
  try {
    await appendMessages(conversationId, [{ role: "assistant", content }], undefined, { formId, cards, notice, ...(noticeName ? { noticeName } : {}) });
  } catch (error) {
    console.error("[assistant form] result message failed", error instanceof Error ? error.message : "error");
  }
  await logAction({
    conversationId,
    userId,
    actorId,
    tool: spec.logTool,
    level: "draft",
    input: { formId },
    outcome: "ok",
    result: { notice },
  });
  return { ok: true, duplicate: false, notice, cards, ...(noticeName ? { noticeName } : {}) } as FormSubmitResult;
}

// --- partner ---------------------------------------------------------------

/** The create_partner input a validated form means. A private person carries no tax data. */
function partnerToolInput(v: PartnerFormValues) {
  const company = v.clientType === "company";
  const country = (v.country?.trim() || "HU").toUpperCase();
  const opt = (x: string | undefined) => (x?.trim() ? x.trim() : undefined);
  const entries = {
    name: v.name.trim(),
    partyType: company ? "company" : "private_person",
    taxNumber: company && country === "HU" ? opt(v.taxNumber) : undefined,
    euVatNumber: company && country !== "HU" ? opt(v.euVatNumber)?.replace(/\s/g, "").toUpperCase() : undefined,
    zipCode: opt(v.zipCode),
    city: opt(v.city),
    address: opt(v.address),
    country,
    email: opt(v.email),
  };
  return Object.fromEntries(Object.entries(entries).filter(([, x]) => x !== undefined));
}

const partnerSpec = (): ConfirmFormSpec<PartnerFormValues> => ({
  readyNotice: "formPartnerReady",
  existsNotice: "formPartnerExists",
  readyContent: "Partner confirmation card shown, NOT created yet.",
  logTool: "form:partner",
  tool: createPartnerTool as ConfirmFormSpec<PartnerFormValues>["tool"],
  strictParse: strictParsePartnerFormValues,
  validate: validatePartnerForm,
  toolInput: partnerToolInput,
  submissionLine: (input) => redactSecrets(`[form partner submitted] ${JSON.stringify(input)}`),
  rebuildCard: (row) => ({
    type: "confirm",
    pendingId: row.id,
    action: "partner",
    expiresAt: row.expiresAt.toISOString(),
    summary: { fields: partnerSummaryFields(row.input as Parameters<typeof partnerSummaryFields>[0]) },
  }),
  existingName: (outcome) => outcome.partner?.name,
});

function runPartnerForm(input: FormSubmitInput, conversation: LoadedConversation): Promise<FormSubmitResult> {
  return runConfirmForm(partnerSpec(), input, conversation);
}

// --- receipt ---------------------------------------------------------------

/** The create_receipt input a validated form means: rows OR one gross total, never both. */
function receiptToolInput(v: ReceiptFormValues) {
  const clientName = v.clientName?.trim();
  return {
    currency: v.currency,
    paymentMethod: v.paymentMethod,
    ...(clientName ? { clientName } : {}),
    ...(v.mode === "lines"
      ? {
          lineItems: v.lineItems.map((l) => ({
            description: l.description.trim(),
            quantity: l.quantity as number,
            unitPrice: l.unitPrice as number,
            vatRate: l.vatRate as number,
            ...(l.unit.trim() ? { unit: l.unit.trim() } : {}),
          })),
        }
      : { totalAmount: v.totalAmount as number, ...(typeof v.vatRate === "number" ? { vatRate: v.vatRate } : {}) }),
  };
}

const receiptSpec = (): ConfirmFormSpec<ReceiptFormValues> => ({
  readyNotice: "formReceiptReady",
  readyContent: "Receipt confirmation card shown, NOT issued yet.",
  logTool: "form:receipt",
  tool: createReceiptTool as ConfirmFormSpec<ReceiptFormValues>["tool"],
  strictParse: strictParseReceiptFormValues,
  validate: validateReceiptForm,
  toolInput: receiptToolInput,
  submissionLine: (input) => redactSecrets(`[form receipt submitted] ${JSON.stringify(input)}`),
  rebuildCard: (row) => ({
    type: "confirm",
    pendingId: row.id,
    action: "receipt",
    expiresAt: row.expiresAt.toISOString(),
    summary: receiptSummary(row.input as Parameters<typeof receiptSummary>[0]),
  }),
});

function runReceiptForm(input: FormSubmitInput, conversation: LoadedConversation): Promise<FormSubmitResult> {
  return runConfirmForm(receiptSpec(), input, conversation);
}
