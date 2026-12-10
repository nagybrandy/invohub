// lib/invoices/draft-preview.ts
// Parses the composer's UNSAVED invoice payload for the live PDF side
// preview (POST /api/invoices/preview/pdf). The payload comes straight from
// the client, so every field is re-read defensively: unknown enums fall back
// to safe defaults, non-finite numbers become 0, text is clipped, and the
// line-item count is capped — pdfkit must never throw (or spin) on it.
// The result is always rendered as an unnumbered draft: the number prints
// as the "Piszkozat" placeholder and the status chip as PISZKOZAT, so a
// preview can never pass for a finalized document.
import { isDocumentLanguage } from "@/lib/companies/billing-settings";
import { isCurrencyCode } from "@/lib/currency/currencies";
import type {
  AdvanceDeduction,
  Invoice,
  InvoiceCurrency,
  InvoiceDocumentType,
  InvoiceLineItem,
  PaymentMethod,
  VatCategory,
  VatRate,
} from "@/lib/invoices/types";

export const DRAFT_PREVIEW_MAX_LINE_ITEMS = 200;

const DOCUMENT_TYPES: InvoiceDocumentType[] = ["invoice", "proforma", "advance", "storno", "modify"];
const PAYMENT_METHODS: PaymentMethod[] = ["transfer", "cash", "card", "other"];
const VAT_CATEGORIES: VatCategory[] = ["normal", "AAM", "TAM", "KBAET", "KBAUK", "AHK", "FAD", "EUFAD37", "ATK"];
const VAT_RATES: VatRate[] = [0, 5, 18, 27];

type Parsed = { ok: true; invoice: Invoice } | { ok: false; error: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown, max: number): string {
  if (typeof value === "number") return String(value).slice(0, max);
  return typeof value === "string" ? value.slice(0, max) : "";
}

function optionalText(value: unknown, max: number): string | undefined {
  const result = text(value, max).trim();
  return result ? result : undefined;
}

function finite(value: unknown): number {
  const n = typeof value === "string" ? Number(value) : value;
  return typeof n === "number" && Number.isFinite(n) ? n : 0;
}

function oneOf<T>(value: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(value as T) ? (value as T) : fallback;
}

function dateText(value: unknown): string {
  const raw = text(value, 40);
  return /^\d{4}-\d{2}-\d{2}/.test(raw) ? raw : new Date().toISOString().slice(0, 10);
}

/** An optional ISO date: invalid input is dropped, never replaced by today. */
function optionalDate(value: unknown): string | undefined {
  const raw = text(value, 40);
  return /^\d{4}-\d{2}-\d{2}/.test(raw) ? raw : undefined;
}

function parseLineItem(value: unknown, index: number): InvoiceLineItem {
  const item = isRecord(value) ? value : {};
  const vatCategory = oneOf(item.vatCategory, VAT_CATEGORIES, "normal");
  return {
    id: text(item.id, 64) || `line-${index + 1}`,
    description: text(item.description, 2000),
    quantity: finite(item.quantity),
    unitPrice: finite(item.unitPrice),
    vatRate: oneOf(finite(item.vatRate) as VatRate, VAT_RATES, vatCategory === "normal" ? 27 : 0),
    vatCategory,
    vatExemptionReason: optionalText(item.vatExemptionReason, 500),
    unit: optionalText(item.unit, 32),
    advanceDeduction: parseAdvanceDeduction(item.advanceDeduction),
    comment: optionalText(item.comment, 500),
  };
}

function parseAdvanceDeduction(value: unknown): AdvanceDeduction | undefined {
  if (!isRecord(value)) return undefined;
  const id = optionalText(value.advanceInvoiceId, 64);
  const number = typeof value.advanceInvoiceNumber === "string" ? optionalText(value.advanceInvoiceNumber, 64) : undefined;
  const date = optionalText(value.advancePaymentDate, 10);
  const rate = finite(value.advanceExchangeRate);
  if (!id || !number || !date || rate <= 0) return undefined;
  return { advanceInvoiceId: id, advanceInvoiceNumber: number, advancePaymentDate: date, advanceExchangeRate: rate };
}

export function parseDraftPreviewInvoice(body: unknown): Parsed {
  if (!isRecord(body) || !isRecord(body.invoice)) {
    return { ok: false, error: "Invoice payload required." };
  }
  const raw = body.invoice;
  if (!Array.isArray(raw.lineItems)) {
    return { ok: false, error: "Invoice lineItems must be an array." };
  }
  if (raw.lineItems.length > DRAFT_PREVIEW_MAX_LINE_ITEMS) {
    return { ok: false, error: `At most ${DRAFT_PREVIEW_MAX_LINE_ITEMS} line items can be previewed.` };
  }

  const currency = isCurrencyCode(raw.currency) ? raw.currency : "HUF";
  const exchangeRate = finite(raw.exchangeRate);
  const now = new Date().toISOString();
  const paymentMethod = PAYMENT_METHODS.includes(raw.paymentMethod as PaymentMethod)
    ? (raw.paymentMethod as PaymentMethod)
    : undefined;

  return {
    ok: true,
    invoice: {
      id: "draft-preview",
      invoiceNumber: "",
      documentType: oneOf(raw.documentType, DOCUMENT_TYPES, "invoice"),
      clientName: text(raw.clientName, 500).trim() || "—",
      clientTaxNumber: optionalText(raw.clientTaxNumber, 64),
      clientId: optionalText(raw.clientId, 64),
      // Buyer address snapshot (Áfa tv. 169. § e) — the preview must show what the finalized PDF will.
      clientZipCode: optionalText(raw.clientZipCode, 16),
      clientCity: optionalText(raw.clientCity, 120),
      clientAddress: optionalText(raw.clientAddress, 300),
      clientCountry: optionalText(raw.clientCountry, 80),
      clientEuVatNumber: optionalText(raw.clientEuVatNumber, 32),
      issueDate: dateText(raw.issueDate),
      fulfillmentDate: optionalDate(raw.fulfillmentDate),
      dueDate: dateText(raw.dueDate),
      status: "draft",
      currency,
      exchangeRate: currency !== "HUF" && exchangeRate > 0 ? exchangeRate : undefined,
      lineItems: raw.lineItems.map(parseLineItem),
      notes: optionalText(raw.notes, 10_000),
      paymentMethod,
      language: isDocumentLanguage(raw.language) ? raw.language : undefined,
      // The reference line of a storno / helyesbítő (Áfa tv. 170. §) is looked up
      // from these by buildInvoicePdfContext, under the session user only.
      modifiesInvoiceId: optionalText(raw.modifiesInvoiceId, 64),
      originalInvoiceId: optionalText(raw.originalInvoiceId, 64),
      createdAt: now,
      updatedAt: now,
    },
  };
}
