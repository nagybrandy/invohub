// lib/assistant/tools/update-invoice-draft.ts  (level: draft)
// Edits a DRAFT only, via updateDraftInvoiceFromPayload (the PATCH /api/v1
// path). The service refuses anything that is not a draft; this tool also has
// no status, numbering or NAV fields, so a draft can never be promoted here.
import { getClientById } from "@/lib/clients/service";
import { getCompanyByUserId } from "@/lib/companies/service";
import { updateDraftInvoiceFromPayload, type ExternalLineItemInput } from "@/lib/invoices/create-from-payload";
import { getInvoiceById } from "@/lib/invoices/service";
import {
  addDays,
  COMMON_JSON_PROPERTIES,
  COMMON_SPEC,
  draftCard,
  missingLineFacts,
  parseStrictObject,
  toServiceLineItems,
  type ParsedLineItem,
} from "@/lib/assistant/tools/draft-shared";
import type { AssistantTool } from "@/lib/assistant/tools/types";

export type UpdateInvoiceDraftInput = {
  id: string;
  clientId?: string;
  lineItems?: ParsedLineItem[];
  issueDate?: string;
  dueDate?: string;
  dueInDays?: number;
  currency?: string;
  paymentMethod?: "transfer" | "cash" | "card" | "other";
  notes?: string;
};

export const updateInvoiceDraftTool: AssistantTool<UpdateInvoiceDraftInput> = {
  name: "update_invoice_draft",
  description:
    "Change a DRAFT document (id from list_invoices or create_invoice_draft). Only the fields you pass change; lineItems, when given, REPLACE all lines. Cannot issue, number or send anything and refuses anything that is not a draft.",
  level: "draft",
  parameters: {
    type: "object",
    properties: { id: { type: "string" }, ...COMMON_JSON_PROPERTIES },
    required: ["id"],
    additionalProperties: false,
  },
  parse: (raw) =>
    parseStrictObject<UpdateInvoiceDraftInput>(raw, { id: { type: "string", required: true, max: 100 }, ...COMMON_SPEC }),

  async execute(input, ctx) {
    const existing = await getInvoiceById(ctx.userId, input.id);
    if (!existing) return { status: "not_found" };
    if (existing.status !== "draft") return { status: "not_draft", hint: "Only drafts can be changed here." };

    if (input.lineItems) {
      const company = await getCompanyByUserId(ctx.userId);
      const missing = missingLineFacts(input.lineItems, company?.vatExempt ?? false);
      if (missing.length > 0) return { status: "needs_info", missing, hint: "Ask the user for the first missing item only." };
    }

    let partner = null;
    if (input.clientId) {
      partner = await getClientById(ctx.userId, input.clientId);
      if (!partner) return { status: "error", message: "No such partner in this account. Use find_partner." };
    }

    const issueDate = input.issueDate ?? existing.issueDate;
    const dueDate = input.dueDate ?? (input.dueInDays !== undefined ? addDays(issueDate, input.dueInDays) : existing.dueDate);
    const existingLines: ExternalLineItemInput[] = existing.lineItems.map((l) => ({
      description: l.description,
      quantity: l.quantity,
      unitPrice: l.unitPrice,
      vatRate: l.vatRate,
      vatCategory: l.vatCategory,
      vatExemptionReason: l.vatExemptionReason,
      unit: l.unit,
    }));

    const result = await updateDraftInvoiceFromPayload(ctx.userId, input.id, {
      clientName: partner?.name ?? existing.clientName,
      ...(partner
        ? {
            clientTaxNumber: partner.taxNumber,
            clientZipCode: partner.zipCode,
            clientCity: partner.city,
            clientAddress: partner.address,
            clientCountry: partner.country,
            clientEuVatNumber: partner.euVatNumber,
          }
        : {}),
      issueDate,
      dueDate,
      currency: input.currency ?? existing.currency,
      paymentMethod: input.paymentMethod,
      notes: input.notes,
      lineItems: input.lineItems ? toServiceLineItems(input.lineItems) : existingLines,
    });

    if (!result.ok) {
      if (result.reason === "validation") return { status: "invalid", message: result.message };
      return { status: result.reason };
    }
    const card = draftCard(result.invoice);
    return {
      status: "updated",
      invoice: { id: card.id, clientName: card.clientName, dueDate: card.dueDate, gross: card.gross, currency: card.currency },
      card,
    };
  },
};
