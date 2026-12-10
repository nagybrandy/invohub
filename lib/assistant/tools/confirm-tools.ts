// lib/assistant/tools/confirm-tools.ts  (level: confirm)
// issue_invoice, send_invoice_email, storno_invoice, mark_invoice_paid,
// create_receipt. Irreversible actions (plan §2.1). For each:
//   execute  = what the model can call. It ONLY validates, resolves everything
//              server-side, stores an assistant_pending_action and returns a card.
//   snapshot = the target's current state (hashed; a change forces re-confirm).
//   commit   = the action itself, through the SAME service function the UI/API
//              uses (incl. its NAV auto-submit). Called only by lib/assistant/confirm.ts
//              after the user clicks the card.
// No tool here accepts a recipient, status, amount-to-NAV or any NAV field from
// the model; the e-mail recipient is resolved by the server and shown on the card.
import { getCompanyByUserId, resolveInvoiceEmailRecipients } from "@/lib/companies/service";
import { FORM_SHOWN_HINT } from "@/lib/assistant/forms/build-invoice-form";
import { buildReceiptForm, receiptSummary } from "@/lib/assistant/forms/receipt-form";
import { invoiceSummary, invoiceState, navInfo, preparePending } from "@/lib/assistant/tools/confirm-shared";
import { parseStrictObject } from "@/lib/assistant/tools/validate";
import type { AssistantTool, CommitResult, ToolContext } from "@/lib/assistant/tools/types";
import { PAYMENT_METHODS } from "@/lib/invoices/payment-status";
import { sendInvoiceNotificationEmail } from "@/lib/invoices/send-invoice-email";
import { finalizeInvoice, getInvoiceById, markInvoicePaid } from "@/lib/invoices/service";
import { performStorno } from "@/lib/invoices/storno-handler";
import { calculateInvoiceTotals } from "@/lib/invoices/calculations";
import { hasBuyerAddress, type Invoice } from "@/lib/invoices/types";
import { VAT_RATES } from "@/lib/invoices/vat";
import { autoSubmitToNavOnFinalize } from "@/lib/nav/auto-submit";
import { calculateLineItemTotals } from "@/lib/receipts/calculations";
import { todayBudapestIso } from "@/lib/dates/iso-day";
import { applyRecurringIssueRules } from "@/lib/recurring/issue-rules";
import { getRecurringOrigin } from "@/lib/recurring/origin";
import { createReceipt, validateReceiptInput, type ReceiptInput } from "@/lib/receipts/service";

type IdInput = { id: string };
const ID_SPEC = { id: { type: "string", required: true, max: 100 } } as const;
const ID_JSON = { type: "object", properties: { id: { type: "string" } }, required: ["id"], additionalProperties: false } as const;

const round2 = (n: number) => Math.round(n * 100) / 100;

async function load(ctx: ToolContext, id: string): Promise<Invoice | null> {
  return getInvoiceById(ctx.userId, id);
}

// --------------------------------------------------------------------------- issue
export const issueInvoiceTool: AssistantTool<IdInput> = {
  name: "issue_invoice",
  description:
    "Ask to ISSUE (finalize) a draft invoice/proforma/advance: it gets its number and, where configured, is reported to NAV. This does NOT issue anything: it shows the user a confirmation card they must press.",
  level: "confirm",
  parameters: ID_JSON as unknown as Record<string, unknown>,
  parse: (raw) => parseStrictObject<IdInput>(raw, ID_SPEC),

  async execute({ id }, ctx) {
    const inv = await load(ctx, id);
    if (!inv) return { status: "not_found" };
    if (inv.status !== "draft") return { status: "not_draft", hint: "Only a draft can be issued." };
    if (inv.documentType !== "proforma" && !hasBuyerAddress(inv)) {
      return { status: "needs_info", missing: ["buyerAddress"], hint: "The buyer's name and address are required to issue. Tell the user to open the draft and add the address." };
    }
    // A recurring-origin draft needs a hand-entered teljesítés date, and issuing
    // resets a stale issue date (shifting the due date): show what will be issued.
    let shown = inv;
    if (await getRecurringOrigin(ctx.userId, inv.id)) {
      if (!inv.fulfillmentDate?.trim()) {
        return { status: "needs_info", missing: ["fulfillmentDate"], hint: "This draft came from a recurring invoice: the fulfilment date (teljesítés dátuma) is required to issue it. Ask the user to open the draft and enter it." };
      }
      shown = applyRecurringIssueRules(inv, todayBudapestIso());
    }
    const nav = navInfo(await getCompanyByUserId(ctx.userId), inv.documentType);
    return preparePending({
      ctx, tool: "issue_invoice", input: { id }, state: invoiceState(inv, { nav }), action: "issue",
      summary: invoiceSummary(shown, nav),
    });
  },

  async snapshot({ id }, ctx) {
    const inv = await load(ctx, id);
    if (!inv) return null;
    return invoiceState(inv, { nav: navInfo(await getCompanyByUserId(ctx.userId), inv.documentType) });
  },

  async commit({ id }, ctx): Promise<CommitResult> {
    const existing = await load(ctx, id);
    if (!existing) return { ok: false, code: "not_found" };
    const result = await finalizeInvoice(ctx.userId, id);
    if (!result.ok) return { ok: false, code: result.reason };
    // The existing NAV path, unchanged: reports only a reportable document, in the account's configured mode. Never throws.
    const nav = await autoSubmitToNavOnFinalize(ctx.userId, existing, result.invoice);
    return { ok: true, summary: { invoiceNumber: result.invoice.invoiceNumber, status: result.invoice.status, nav: nav?.outcome ?? null } };
  },
};

// --------------------------------------------------------------------------- send
type SendInput = { id: string; to: string[] };

export const sendInvoiceEmailTool: AssistantTool<IdInput> = {
  name: "send_invoice_email",
  description:
    "Ask to E-MAIL an already issued invoice to its partner. The recipient is resolved by the server (partner or company default) and cannot be set. This does NOT send anything: it shows a confirmation card.",
  level: "confirm",
  parameters: ID_JSON as unknown as Record<string, unknown>,
  parse: (raw) => parseStrictObject<IdInput>(raw, ID_SPEC),

  async execute({ id }, ctx) {
    const inv = await load(ctx, id);
    if (!inv) return { status: "not_found" };
    // Sending must never be a back door to issuing: a draft has to be issued first.
    if (inv.status === "draft") return { status: "not_issued", hint: "Issue the draft first (issue_invoice), then send it." };
    const to = await resolveInvoiceEmailRecipients(ctx.userId, inv.clientName);
    if (to.length === 0) {
      return { status: "needs_info", missing: ["recipientEmail"], hint: "No e-mail address is saved for this partner or as a company default. Ask the user to add one." };
    }
    const nav = navInfo(await getCompanyByUserId(ctx.userId), null);
    return preparePending({
      ctx, tool: "send_invoice_email", input: { id, to }, state: invoiceState(inv, { to }), action: "send",
      summary: { ...invoiceSummary(inv, nav), recipients: to },
    });
  },

  async snapshot(input, ctx) {
    const { id } = input as unknown as SendInput;
    const inv = await load(ctx, id);
    if (!inv) return null;
    return invoiceState(inv, { to: await resolveInvoiceEmailRecipients(ctx.userId, inv.clientName) });
  },

  async commit(input, ctx): Promise<CommitResult> {
    const { id, to } = input as unknown as SendInput;
    // Exactly the recipients shown on the card; markSent:false so this can never finalize a draft.
    const result = await sendInvoiceNotificationEmail(ctx.userId, id, { to, markSent: false });
    if (!result.ok) return { ok: false, code: result.code ?? "emailSendFailed" };
    return { ok: true, summary: { to: result.to ?? to, cc: result.cc ?? [] } };
  },
};

// --------------------------------------------------------------------------- storno
export const stornoInvoiceTool: AssistantTool<IdInput> = {
  name: "storno_invoice",
  description:
    "Ask to CANCEL (storno) an issued invoice by creating a storno document. This does NOT cancel anything: it shows a confirmation card.",
  level: "confirm",
  parameters: ID_JSON as unknown as Record<string, unknown>,
  parse: (raw) => parseStrictObject<IdInput>(raw, ID_SPEC),

  async execute({ id }, ctx) {
    const inv = await load(ctx, id);
    if (!inv) return { status: "not_found" };
    if (inv.status === "draft") return { status: "not_issued", hint: "A draft has no number to cancel; it can simply be deleted in the app." };
    if (inv.documentType === "proforma" || inv.documentType === "storno" || inv.status === "cancelled") {
      return { status: "not_allowed", hint: "A proforma, a storno document or an already cancelled invoice cannot be stornoed." };
    }
    const nav = navInfo(await getCompanyByUserId(ctx.userId), "storno");
    return preparePending({
      ctx, tool: "storno_invoice", input: { id }, state: invoiceState(inv, { nav }), action: "storno",
      summary: invoiceSummary(inv, nav),
    });
  },

  async snapshot({ id }, ctx) {
    const inv = await load(ctx, id);
    if (!inv) return null;
    return invoiceState(inv, { nav: navInfo(await getCompanyByUserId(ctx.userId), "storno") });
  },

  async commit({ id }, ctx): Promise<CommitResult> {
    // performStorno owns the guards and the NAV report (STORNO referencing the original).
    const result = await performStorno(ctx.userId, id);
    if (!result.ok) return { ok: false, code: result.reason };
    return { ok: true, summary: { invoiceNumber: result.invoice.invoiceNumber, nav: result.nav?.outcome ?? null } };
  },
};

// --------------------------------------------------------------------------- mark paid
type PaidInput = { id: string; paymentMethod?: (typeof PAYMENT_METHODS)[number]; paidAt?: string; paidAmount?: number };

export const markInvoicePaidTool: AssistantTool<PaidInput> = {
  name: "mark_invoice_paid",
  description:
    "Ask to record a payment on an issued invoice (default: the full outstanding amount, today). This does NOT record anything: it shows a confirmation card.",
  level: "confirm",
  parameters: {
    type: "object",
    properties: {
      id: { type: "string" },
      paymentMethod: { type: "string", enum: PAYMENT_METHODS },
      paidAt: { type: "string", description: "YYYY-MM-DD; default today." },
      paidAmount: { type: "number", description: "Amount of this payment; default the full outstanding amount." },
    },
    required: ["id"],
    additionalProperties: false,
  },
  parse: (raw) =>
    parseStrictObject<PaidInput>(raw, {
      ...ID_SPEC,
      paymentMethod: { type: "enum", values: PAYMENT_METHODS },
      paidAt: { type: "date" },
      paidAmount: { type: "number", min: 0 },
    }),

  async execute(input, ctx) {
    const inv = await load(ctx, input.id);
    if (!inv) return { status: "not_found" };
    if (inv.status === "draft") return { status: "not_issued", hint: "Only an issued invoice can be marked paid." };
    if (inv.documentType === "proforma" || inv.documentType === "storno" || inv.status === "cancelled") {
      return { status: "not_allowed", hint: "A proforma, storno or cancelled invoice cannot be marked paid." };
    }
    const outstanding = Math.max(0, round2(calculateInvoiceTotals(inv.lineItems).totalAmount - (inv.paidAmount ?? 0)));
    if (outstanding === 0) return { status: "not_allowed", hint: "This invoice is already fully paid." };
    const paidAmount = input.paidAmount ?? outstanding;
    if (paidAmount <= 0 || paidAmount > outstanding) {
      return { status: "invalid", message: `paidAmount must be between 0 and the outstanding ${outstanding}.` };
    }
    // The resolved amount is stored, so the card and the executed action cannot differ.
    const stored: Record<string, unknown> = { id: input.id, paidAmount };
    if (input.paymentMethod) stored.paymentMethod = input.paymentMethod;
    if (input.paidAt) stored.paidAt = input.paidAt;
    const nav = navInfo(null, null);
    return preparePending({
      ctx, tool: "mark_invoice_paid", input: stored, state: invoiceState(inv), action: "paid",
      summary: { ...invoiceSummary(inv, nav), paidAmount, ...(input.paidAt ? { paidAt: input.paidAt } : {}), ...(input.paymentMethod ? { paymentMethod: input.paymentMethod } : {}) },
    });
  },

  async snapshot({ id }, ctx) {
    const inv = await load(ctx, id);
    return inv ? invoiceState(inv) : null;
  },

  async commit(input, ctx): Promise<CommitResult> {
    const updated = await markInvoicePaid(ctx.userId, input.id, {
      paymentMethod: input.paymentMethod,
      paidAt: input.paidAt,
      paidAmount: input.paidAmount,
    });
    if (!updated) return { ok: false, code: "not_found" };
    return { ok: true, summary: { status: updated.status, paidAmount: updated.paidAmount ?? null } };
  },
};

// --------------------------------------------------------------------------- receipt
type ReceiptToolInput = {
  clientName?: string;
  currency?: string;
  paymentMethod?: (typeof PAYMENT_METHODS)[number];
  totalAmount?: number;
  vatRate?: number;
  lineItems?: { description: string; quantity: number; unitPrice: number; vatRate: number; unit?: string }[];
};

export const createReceiptTool: AssistantTool<ReceiptToolInput> = {
  name: "create_receipt",
  description:
    "Ask to ISSUE a nyugta (receipt): either a gross totalAmount (with its vatRate, unless the company is alanyi adómentes), or lineItems with a VAT rate each. Never guess amounts or VAT. Call it with whatever is known: with neither a total nor items the tool answers needs_info and the user sees a form (reply with one short sentence, do not list the fields). This does NOT issue it: it shows a confirmation card.",
  level: "confirm",
  parameters: {
    type: "object",
    properties: {
      clientName: { type: "string" },
      currency: { type: "string", description: "ISO code; default HUF." },
      paymentMethod: { type: "string", enum: PAYMENT_METHODS },
      totalAmount: { type: "number", description: "Gross total. Use instead of lineItems." },
      vatRate: { type: "integer", enum: VAT_RATES, description: "VAT rate of totalAmount (ignored for an alanyi adómentes company)." },
      lineItems: {
        type: "array",
        maxItems: 30,
        items: {
          type: "object",
          properties: {
            description: { type: "string" },
            quantity: { type: "number" },
            unitPrice: { type: "number", description: "Net unit price." },
            vatRate: { type: "integer", enum: VAT_RATES },
            unit: { type: "string" },
          },
          required: ["description", "quantity", "unitPrice", "vatRate"],
          additionalProperties: false,
        },
      },
    },
    additionalProperties: false,
  },
  parse: (raw) =>
    parseStrictObject<ReceiptToolInput>(raw, {
      clientName: { type: "string", max: 100 },
      currency: { type: "string", pattern: /^[A-Z]{3}$/ },
      paymentMethod: { type: "enum", values: PAYMENT_METHODS },
      totalAmount: { type: "number", min: 0 },
      vatRate: { type: "number", oneOf: VAT_RATES },
      lineItems: {
        type: "array",
        max: 30,
        item: {
          description: { type: "string", required: true, max: 200 },
          quantity: { type: "number", required: true, min: 0 },
          unitPrice: { type: "number", required: true, min: 0 },
          vatRate: { type: "number", required: true, oneOf: VAT_RATES },
          unit: { type: "string", max: 20 },
        },
      },
    }),

  async execute(input, ctx) {
    const hasLines = !!input.lineItems && input.lineItems.length > 0;
    if (hasLines && input.totalAmount !== undefined) {
      return { status: "invalid", message: "Give either totalAmount or lineItems, not both." };
    }
    // A total of a VAT-registered company needs its VAT rate: the NAV daily receipt report
    // sums amounts per rate. An AAM company's total is "Alanyi adómentes" (no rate).
    const company = hasLines ? null : await getCompanyByUserId(ctx.userId);
    const askVatRate = !hasLines && !(company?.vatExempt ?? false);
    const vatRate = askVatRate ? input.vatRate : undefined;
    if (!hasLines && (input.totalAmount === undefined || (askVatRate && vatRate === undefined))) {
      // The server shows a form prefilled from what is known; the model never sees its fields.
      return { status: "needs_info", form: "shown", hint: FORM_SHOWN_HINT, card: buildReceiptForm({ ...input, vatRate }, { askVatRate }) };
    }
    const stored: ReceiptInput = {
      currency: input.currency ?? "HUF",
      ...(input.clientName ? { clientName: input.clientName } : {}),
      ...(input.paymentMethod ? { paymentMethod: input.paymentMethod } : {}),
      ...(hasLines ? { lineItems: input.lineItems } : { totalAmount: input.totalAmount, ...(vatRate !== undefined ? { vatRate } : {}) }),
    };
    const error = validateReceiptInput(stored);
    if (error) return { status: "invalid", message: error };
    const summary = receiptSummary(stored);
    return preparePending({
      ctx, tool: "create_receipt", input: stored as Record<string, unknown>, state: { receipt: true, gross: summary.gross }, action: "receipt",
      summary,
    });
  },

  // A receipt has no existing target to drift; the stored input is the whole content.
  async snapshot(input) {
    const i = input as unknown as ReceiptInput;
    const gross = i.lineItems?.length ? round2(calculateLineItemTotals(i.lineItems).grossTotal) : i.totalAmount;
    return { receipt: true, gross };
  },

  async commit(input, ctx): Promise<CommitResult> {
    // The receipt number is issued by the server (createReceipt); the stored input carries none.
    const receipt = await createReceipt(ctx.userId, input as unknown as ReceiptInput);
    return { ok: true, summary: { receiptNumber: receipt.receiptNumber, totalAmount: receipt.totalAmount, currency: receipt.currency } };
  },
};
