// lib/assistant/tools/get-invoice.ts  (level: read)
// One invoice of THIS account with its lines, partner and status — e.g. to
// offer "the same items as last time". Free-text notes are not returned.
import { calculateInvoiceTotals } from "@/lib/invoices/calculations";
import { getInvoiceById } from "@/lib/invoices/service";
import { parseStrictObject } from "@/lib/assistant/tools/validate";
import type { AssistantTool } from "@/lib/assistant/tools/types";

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
    return {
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
        gross: calculateInvoiceTotals(inv.lineItems).totalAmount,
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
