// lib/assistant/tools/list-invoices.ts  (level: read)
import { calculateInvoiceTotals } from "@/lib/invoices/calculations";
import { INVOICE_LIST_STATUSES } from "@/lib/invoices/list-query";
import type { InvoiceStatus } from "@/lib/invoices/types";
import { listInvoices } from "@/lib/invoices/service";
import { parseStrictObject } from "@/lib/assistant/tools/validate";
import type { AssistantTool } from "@/lib/assistant/tools/types";
import type { InvoiceListCardData } from "@/lib/assistant/cards";

type Input = { status?: InvoiceStatus; search?: string; limit?: number };

const MAX_LIMIT = 20;
/** Rows on the result card; the model still reads every row it asked for. */
export const LIST_CARD_ROWS = 8;
export const RESULT_CARD_HINT = "A card with these rows is shown. Summarise in 1-2 sentences; do not repeat the rows.";

export const listInvoicesTool: AssistantTool<Input> = {
  name: "list_invoices",
  description:
    "List or search the user's invoices (newest first). Optional status filter and a free-text search over partner name / invoice number. Returns at most 20.",
  level: "read",
  parameters: {
    type: "object",
    properties: {
      status: { type: "string", enum: INVOICE_LIST_STATUSES },
      search: { type: "string", description: "Partner name or invoice number fragment." },
      limit: { type: "integer", minimum: 1, maximum: MAX_LIMIT },
    },
    additionalProperties: false,
  },
  parse: (raw) =>
    parseStrictObject<Input>(raw, {
      status: { type: "enum", values: INVOICE_LIST_STATUSES },
      search: { type: "string", max: 100 },
      limit: { type: "integer", min: 1 },
    }),
  async execute(input, ctx) {
    const limit = Math.min(input.limit ?? 10, MAX_LIMIT);
    const result = await listInvoices(ctx.userId, { status: input.status, search: input.search, limit });
    const invoices = result.invoices.map((inv) => ({
      id: inv.id,
      invoiceNumber: inv.invoiceNumber,
      documentType: inv.documentType,
      clientName: inv.clientName,
      status: inv.status,
      issueDate: inv.issueDate,
      dueDate: inv.dueDate,
      currency: inv.currency,
      gross: calculateInvoiceTotals(inv.lineItems).totalAmount,
    }));
    if (invoices.length === 0) return { total: result.total, invoices };
    const card: InvoiceListCardData = {
      type: "invoiceList",
      total: result.total,
      rows: invoices.slice(0, LIST_CARD_ROWS).map((inv) => ({
        id: inv.id,
        number: inv.invoiceNumber?.trim() ? inv.invoiceNumber : null,
        documentType: inv.documentType,
        clientName: inv.clientName,
        dueDate: inv.dueDate,
        gross: inv.gross,
        currency: inv.currency,
        status: inv.status,
      })),
    };
    return { total: result.total, invoices, hint: RESULT_CARD_HINT, card };
  },
};
