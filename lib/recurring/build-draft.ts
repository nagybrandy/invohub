// lib/recurring/build-draft.ts
// Pure: builds the draft invoice a due recurring template produces. Field by
// field from the template (never a spread of a source invoice, which would
// carry dates, exchange rate and NAV/correction links). See
// docs/plans/2026-12-06-recurring-invoices.md §4.
import { createId } from "@/lib/id";
import { isDocumentLanguage } from "@/lib/companies/billing-settings";
import { addDaysIso } from "@/lib/dates/iso-day";
import type {
  Invoice,
  InvoiceCurrency,
  InvoiceLineItem,
  PaymentMethod,
  VatCategory,
  VatRate,
} from "@/lib/invoices/types";

/** Line item as stored in recurring_invoice_template.line_items (no id). */
export type TemplateLine = {
  description: string;
  quantity: number;
  unitPrice: number;
  unit?: string | null;
  vatRate: number;
  vatCategory: string;
  vatExemptionReason?: string | null;
  comment?: string | null;
  sortOrder: number;
};

export type DraftTemplate = {
  clientName: string;
  documentType: string;
  currency: string;
  language: string | null;
  paymentMethod: string | null;
  paymentTermDays: number;
  notes: string | null;
  lineItems: unknown;
};

/** Live partner row (taken at generation time, not the snapshot). */
export type DraftClient = {
  id: string;
  name: string;
  taxNumber: string | null;
  euVatNumber: string | null;
  address: string | null;
  city: string | null;
  zipCode: string | null;
  country: string | null;
};

export function snapshotLines(lines: InvoiceLineItem[]): TemplateLine[] {
  return lines.map((l, i) => ({
    description: l.description,
    quantity: l.quantity,
    unitPrice: l.unitPrice,
    unit: l.unit ?? null,
    vatRate: l.vatRate,
    vatCategory: l.vatCategory,
    vatExemptionReason: l.vatExemptionReason ?? null,
    comment: l.comment ?? null,
    sortOrder: i,
  }));
}

/** Notes with any legacy "Teljesítés: …" line removed (the draft carries no teljesítés date). */
export function stripFulfillmentNote(notes: string | null | undefined): string | null {
  if (!notes) return null;
  const cleaned = notes
    .split("\n")
    .filter((line) => !/Teljes[ií]t[eé]s:/i.test(line))
    .join("\n")
    .trim();
  return cleaned || null;
}

/**
 * @param today Budapest calendar day of generation; becomes the (placeholder)
 * issue date because the column is NOT NULL. fulfillmentDate stays undefined:
 * the user confirms it on the draft (owner decision 2026-09-22).
 */
export function buildDraftInvoice(
  template: DraftTemplate,
  client: DraftClient,
  today: string,
  now: Date
): Invoice {
  const lines = (Array.isArray(template.lineItems) ? (template.lineItems as TemplateLine[]) : [])
    .slice()
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map(
      (l): InvoiceLineItem => ({
        id: createId(),
        description: l.description,
        quantity: Number(l.quantity),
        unitPrice: Number(l.unitPrice),
        vatRate: l.vatRate as VatRate,
        vatCategory: l.vatCategory as VatCategory,
        vatExemptionReason: l.vatExemptionReason ?? undefined,
        unit: l.unit ?? undefined,
        comment: l.comment ?? undefined,
      })
    );
  const stamp = now.toISOString();
  return {
    id: createId(),
    invoiceNumber: "",
    documentType: "invoice",
    clientId: client.id,
    clientName: client.name,
    clientTaxNumber: client.taxNumber ?? undefined,
    clientEuVatNumber: client.euVatNumber ?? undefined,
    clientZipCode: client.zipCode ?? undefined,
    clientCity: client.city ?? undefined,
    clientAddress: client.address ?? undefined,
    clientCountry: client.country ?? undefined,
    issueDate: today,
    dueDate: addDaysIso(today, template.paymentTermDays),
    status: "draft",
    currency: template.currency as InvoiceCurrency,
    lineItems: lines,
    notes: stripFulfillmentNote(template.notes) ?? undefined,
    paymentMethod: (template.paymentMethod as PaymentMethod | null) ?? undefined,
    language: isDocumentLanguage(template.language) ? template.language : undefined,
    createdAt: stamp,
    updatedAt: stamp,
  };
}
