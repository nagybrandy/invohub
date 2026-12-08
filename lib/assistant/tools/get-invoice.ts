// lib/assistant/tools/get-invoice.ts  (level: read)
// One invoice of THIS account with its lines, partner and status — e.g. to
// offer "the same items as last time". Free-text notes are not returned.
import { calculateInvoiceTotals } from "@/lib/invoices/calculations";
import { getInvoiceById } from "@/lib/invoices/service";
import { isOverdue } from "@/lib/invoices/status-visuals";
import { parseStrictObject } from "@/lib/assistant/tools/validate";
import type { AssistantTool } from "@/lib/assistant/tools/types";
import type { InvoiceCardData } from "@/lib/assistant/cards";

/** Line descriptions on the result card; the model still reads every line. */
export const INVOICE_CARD_LINES = 5;
export const INVOICE_CARD_HINT = "A card with this invoice is shown. Summarise in 1-2 sentences; do not repeat its fields.";

type Input = { id: string };

export const getInvoiceTool: AssistantTool<Input> = {
  name: "get_invoice",
  description: "Get one invoice (id from list_invoices): status, partner, dates, totals and its line items.",
  level: "read",
  parameters: {
    type: "object",
    properties: { id: { type: "string" } },
    required: ["id"],
    additionalProperties: false,
  },
  parse: (raw) => parseStrictObject<Input>(raw, { id: { type: "string", required: true, max: 100 } }),
  async execute(input, ctx) {
    const inv = await getInvoiceById(ctx.userId, input.id);
    if (!inv) return { status: "not_found" };
    const gross = calculateInvoiceTotals(inv.lineItems).totalAmount;
    const card: InvoiceCardData = {
      type: "invoice",
      id: inv.id,
      number: inv.invoiceNumber?.trim() ? inv.invoiceNumber : null,
      documentType: inv.documentType,
      clientName: inv.clientName,
      issueDate: inv.issueDate,
      dueDate: inv.dueDate,
      gross,
      paidAmount: Number(inv.paidAmount) || 0,
      currency: inv.currency,
      // The stored status lags behind the due date; show what the invoice list shows.
      status: isOverdue(inv) ? "overdue" : inv.status,
      lines: inv.lineItems
        .map((l) => l.description?.trim())
        .filter((d): d is string => Boolean(d))
        .slice(0, INVOICE_CARD_LINES),
      lineCount: inv.lineItems.length,
    };
    return {
      hint: INVOICE_CARD_HINT,
      card,
      invoice: {
        id: inv.id,
        invoiceNumber: inv.invoiceNumber,
        documentType: inv.documentType,
        status: inv.status,
        clientName: inv.clientName,
        clientTaxNumber: inv.clientTaxNumber,
        clientCity: inv.clientCity,
        issueDate: inv.issueDate,
        dueDate: inv.dueDate,
        currency: inv.currency,
        paidAmount: inv.paidAmount,
        gross,
        lineItems: inv.lineItems.map((l) => ({
          description: l.description,
          quantity: l.quantity,
          unitPrice: l.unitPrice,
          vatRate: l.vatRate,
          unit: l.unit,
        })),
      },
    };
  },
};
