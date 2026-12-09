// lib/assistant/tools/draft-shared.ts
// Shared pieces of the draft-level tools. Everything NAV- or tax-shaped
// (vatCategory, exemption reasons, status, numbering, e-mail, NAV submission)
// is deliberately NOT accepted from the model: the existing create/update
// services derive it (mapLineItems / company profile). The model supplies
// plain business facts only.
import type { DraftCardData } from "@/lib/assistant/cards";
import { parseStrictObject } from "@/lib/assistant/tools/validate";
import { PAYMENT_METHODS } from "@/lib/invoices/payment-status";
import { calculateInvoiceTotals } from "@/lib/invoices/calculations";
import { VAT_RATES } from "@/lib/invoices/vat";
import type { ExternalLineItemInput } from "@/lib/invoices/create-from-payload";
import type { Invoice } from "@/lib/invoices/types";

export const DRAFT_DOCUMENT_TYPES = ["invoice", "proforma", "advance"] as const;
export type DraftDocumentType = (typeof DRAFT_DOCUMENT_TYPES)[number];

export const LINE_ITEM_SPEC = {
  description: { type: "string", required: true, max: 200 },
  quantity: { type: "number", required: true, min: 0 },
  unitPrice: { type: "number", required: true, min: 0 },
  vatRate: { type: "number", oneOf: VAT_RATES },
  unit: { type: "string", max: 20 },
} as const;

/** Fields shared by create and update (all optional at parse time; "missing" is decided in execute). */
export const COMMON_SPEC = {
  clientId: { type: "string", max: 100 },
  lineItems: { type: "array", max: 30, item: LINE_ITEM_SPEC },
  issueDate: { type: "date" },
  dueDate: { type: "date" },
  dueInDays: { type: "number", min: 0, max: 365 },
  currency: { type: "string", pattern: /^[A-Z]{3}$/ },
  paymentMethod: { type: "enum", values: PAYMENT_METHODS },
  notes: { type: "string", max: 1000 },
} as const;

export const COMMON_JSON_PROPERTIES = {
  clientId: { type: "string", description: "Id of a saved partner, from find_partner or a choice the user made." },
  lineItems: {
    type: "array",
    maxItems: 30,
    items: {
      type: "object",
      properties: {
        description: { type: "string" },
        quantity: { type: "number" },
        unitPrice: { type: "number", description: "Net unit price, in the invoice currency." },
        vatRate: { type: "integer", enum: VAT_RATES, description: "Ask the user if unknown; never guess." },
        unit: { type: "string", description: "e.g. db, óra, hó" },
      },
      required: ["description", "quantity", "unitPrice"],
      additionalProperties: false,
    },
  },
  issueDate: { type: "string", description: "YYYY-MM-DD; defaults to today." },
  dueDate: { type: "string", description: "YYYY-MM-DD." },
  dueInDays: { type: "integer", description: "Due date = issue date + N days." },
  currency: { type: "string", description: "ISO code, e.g. HUF, EUR." },
  paymentMethod: { type: "string", enum: PAYMENT_METHODS },
  notes: { type: "string" },
} as const;

export { parseStrictObject };

export type ParsedLineItem = { description: string; quantity: number; unitPrice: number; vatRate?: number; unit?: string };

export function addDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function today(): string {
  return new Date().toISOString().slice(0, 10);
}

/** Which line facts are still missing. A VAT rate is never defaulted for a VAT-registered company. */
export function missingLineFacts(items: ParsedLineItem[] | undefined, vatExempt: boolean): string[] {
  if (!items || items.length === 0) return ["lineItems"];
  const missing: string[] = [];
  items.forEach((item, i) => {
    if (!vatExempt && item.vatRate === undefined) missing.push(`lineItems[${i}].vatRate`);
  });
  return missing;
}

/** Items → the shape the existing service validates and maps. */
export function toServiceLineItems(items: ParsedLineItem[]): ExternalLineItemInput[] {
  return items.map((item) => {
    const out: ExternalLineItemInput = { description: item.description, quantity: item.quantity, unitPrice: item.unitPrice };
    if (item.vatRate !== undefined) out.vatRate = item.vatRate as ExternalLineItemInput["vatRate"];
    if (item.unit) out.unit = item.unit;
    return out;
  });
}

export function draftCard(inv: Invoice): DraftCardData {
  return {
    type: "draft",
    id: inv.id,
    documentType: (inv.documentType === "proforma" || inv.documentType === "advance" ? inv.documentType : "invoice"),
    clientName: inv.clientName,
    currency: inv.currency,
    gross: calculateInvoiceTotals(inv.lineItems).totalAmount,
    dueDate: inv.dueDate,
    lineCount: inv.lineItems.length,
  };
}
