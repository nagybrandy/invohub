// lib/assistant/tools/confirm-shared.ts
// Shared pieces of the confirm-level tools. A confirm-level tool's `execute`
// (what the model can trigger) only builds a pending action + card via
// `preparePending`; the real work lives in its `commit`, which only the
// confirm route calls.
import type { ConfirmAction, ConfirmCardData } from "@/lib/assistant/cards";
import { createPendingAction } from "@/lib/assistant/pending";
import type { ToolContext } from "@/lib/assistant/tools/types";
import type { Company } from "@/lib/companies/service";
import { calculateInvoiceTotals } from "@/lib/invoices/calculations";
import type { Invoice } from "@/lib/invoices/types";
import { isNavAutoSubmitConfigured } from "@/lib/nav/auto-submit";
import { isNavReportableDocumentType } from "@/lib/nav/submission-guard";

export const PREPARE_HINT =
  "NOTHING has been done yet. The user now sees a confirmation card and must press its button. Do not say the action was completed or ask them to type 'yes'.";

/** Whether the existing finalize flow will report this document to NAV, and in which configured mode. */
export function navInfo(company: Company | null, documentType: Invoice["documentType"] | null) {
  const navMode = company?.navEnvironment ?? "demo";
  const willSubmitToNav = documentType !== null && isNavReportableDocumentType(documentType) && isNavAutoSubmitConfigured(company);
  return { willSubmitToNav, navMode: String(navMode) };
}

export function grossOf(inv: Invoice): number {
  return calculateInvoiceTotals(inv.lineItems).totalAmount;
}

/** The part of an invoice whose change must invalidate a shown card. */
export function invoiceState(inv: Invoice, extra: Record<string, unknown> = {}) {
  return {
    id: inv.id,
    status: inv.status,
    invoiceNumber: inv.invoiceNumber,
    documentType: inv.documentType,
    updatedAt: inv.updatedAt,
    gross: grossOf(inv),
    paidAmount: inv.paidAmount ?? 0,
    ...extra,
  };
}

export async function preparePending(args: {
  ctx: ToolContext;
  tool: string;
  input: Record<string, unknown>;
  state: unknown;
  action: ConfirmAction;
  summary: ConfirmCardData["summary"];
}) {
  if (!args.ctx.conversationId) return { status: "error", message: "No conversation to attach the confirmation to." };
  const pending = await createPendingAction({
    conversationId: args.ctx.conversationId,
    userId: args.ctx.userId,
    tool: args.tool,
    input: args.input,
    state: args.state,
  });
  const card: ConfirmCardData = {
    type: "confirm",
    pendingId: pending.id,
    action: args.action,
    expiresAt: pending.expiresAt,
    summary: args.summary,
  };
  return { status: "awaiting_confirmation", hint: PREPARE_HINT, card };
}

export function invoiceSummary(inv: Invoice, nav: { willSubmitToNav: boolean; navMode: string }): ConfirmCardData["summary"] {
  return {
    documentType: inv.documentType,
    number: inv.invoiceNumber || undefined,
    clientName: inv.clientName,
    gross: grossOf(inv),
    currency: inv.currency,
    dueDate: inv.dueDate,
    ...nav,
  };
}
