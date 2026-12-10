import type { DocumentLanguage } from "@/lib/companies/billing-settings";
import type { NavListStatus } from "@/lib/nav/nav-indicator";
import type { PartnerAutoSaveResult } from "@/lib/clients/auto-save";
// lib/invoices/types.ts
// Domain types for invoices (served from Neon via lib/invoices/service.ts).

export type InvoiceStatus =
  | "draft"
  | "proforma"
  | "sent"
  | "paid"
  | "partially_paid"
  | "unpaid"
  | "overdue"
  | "cancelled";

/** Drives the numbering prefix (INV-/DBK-/ELO-) and which NAV document kind is submitted. */
export type InvoiceDocumentType =
  | "invoice"
  | "proforma"
  | "advance"
  | "storno"
  | "modify";

export type VatRate = 0 | 5 | 18 | 27;

/**
 * NAV-style VAT treatment per line:
 * - normal: taxed at 0/5/18/27%
 * - AAM: alanyi adómentes (VAT-exempt sole trader status)
 * - TAM: tárgyi adómentes (subject-matter exempt)
 * - KBAET: EU intra-community exempt (without new means of transport)
 * - KBAUK: EU intra-community exempt (new means of transport)
 * - AHK: LEGACY, not a valid NAV vatExemption case; stored drafts only, cannot be submitted
 * - FAD: fordított adózás (domestic reverse charge, Áfa tv. 142. §)
 * - EUFAD37: intra-EU B2B service, NAV vatOutOfScope/EUFAD37 (reverse charge, Áfa tv. 37. §)
 * - ATK: outside the scope of VAT ("áfa tárgyi hatályán kívüli")
 */
export type VatCategory = "normal" | "AAM" | "TAM" | "KBAET" | "KBAUK" | "AHK" | "FAD" | "EUFAD37" | "ATK";

/**
 * ISO-4217 code. HUF, or any currency the MNB publishes a rate for
 * (see lib/currency/currencies.ts) — the HUF rate is mandatory on a foreign
 * currency invoice.
 */
export type InvoiceCurrency = string;

export type PaymentMethod = "transfer" | "cash" | "card" | "other";

export interface InvoiceLineItem {
  id: string;
  description: string;
  quantity: number;
  unitPrice: number;
  vatRate: VatRate;
  vatCategory: VatCategory;
  /** Human-readable exemption/reverse-charge reason. Auto-filled from vatCategory when omitted. */
  vatExemptionReason?: string;
  /**
   * Unit of measure (db/óra/nap/…) — nullable/additive column on
   * invoice_line_item, shown next to quantity on the PDF/HTML document.
   * Optional so it never forces a value NAV submission doesn't expect yet.
   */
  unit?: string;
  /** Per-line remark ("megjegyzés") printed under the description on the PDF. Not sent to NAV. */
  comment?: string;
  /**
   * Set on a végszámla line that deducts an előlegszámla (negative amounts).
   * Snapshot of the advance as of deduction, so the issued document and its
   * NAV report never depend on a later read of the advance. See
   * lib/invoices/advance-deduction.ts.
   */
  advanceDeduction?: AdvanceDeduction;
}

export interface AdvanceDeduction {
  /** The deducted advance invoice (never altered by the deduction). */
  advanceInvoiceId: string;
  /** Its sorszám — NAV <advanceOriginalInvoice>. */
  advanceInvoiceNumber: string;
  /** ISO YYYY-MM-DD — NAV <advancePaymentDate>. */
  advancePaymentDate: string;
  /** HUF rate of the ADVANCE itself (1 for HUF) — NAV <advanceExchangeRate>. */
  advanceExchangeRate: number;
}

export interface Invoice {
  /** Latest NAV outcome for list/card dots — attached by listInvoices and the dashboard, absent elsewhere. */
  navStatus?: NavListStatus;
  id: string;
  /** Empty string until finalized (assigned atomically from lib/invoices/numbering.ts). */
  invoiceNumber: string;
  documentType: InvoiceDocumentType;
  clientName: string;
  clientTaxNumber?: string;
  /**
   * Buyer address SNAPSHOT as of issuance (Áfa tv. 169. § e) — captured at
   * save time, independent of the linked client (which may move
   * afterwards). See lib/invoices/build-pdf-context.ts for the fallback to
   * the linked client on invoices saved before this existed.
   */
  clientZipCode?: string;
  clientCity?: string;
  clientAddress?: string;
  clientCountry?: string;
  clientEuVatNumber?: string;
  /** Linked partner row when the invoice was created from the client picker. */
  clientId?: string;
  issueDate: string;
  dueDate: string;
  /**
   * Teljesítés dátuma — ISO `YYYY-MM-DD` performance date (Áfa tv. 169. §;
   * also the NAV `<invoiceDeliveryDate>`). Optional: when unset, callers
   * fall back to `issueDate` (see lib/invoices/fulfillment-date.ts's
   * resolveFulfillmentDate for the DB read-time legacy-notes fallback, and
   * lib/nav/invoice-xml.ts's buildNavInvoiceXml for the NAV precedence
   * chain — invoiceDeliveryDate override ?? fulfillmentDate ?? issueDate).
   */
  fulfillmentDate?: string;
  status: InvoiceStatus;
  currency: InvoiceCurrency;
  /** Manual HUF exchange rate for non-HUF invoices. */
  exchangeRate?: number;
  lineItems: InvoiceLineItem[];
  notes?: string;
  paymentMethod?: PaymentMethod;
  /** Language the PDF/document is issued in. Unset = Hungarian. */
  language?: DocumentLanguage;
  paidAt?: string;
  paidAmount?: number;
  /** Present on a storno document; points at the invoice it cancels. */
  originalInvoiceId?: string;
  /** Present on a helyesbítő (correction) document; points at what it modifies. */
  modifiesInvoiceId?: string;
  /** 1-based count of corrections issued against the same original invoice. */
  modificationIndex?: number;
  /** Present on a számla created from a díjbekérő; points back at the proforma. */
  convertedFromInvoiceId?: string;
  createdAt: string;
  updatedAt: string;
  /**
   * Transient (never persisted): what the issue-time partner auto-save did.
   * Set only on the object upsertInvoice returns; session routes pass it
   * through for the composer toast, the public v1 API strips it.
   */
  partnerAutoSave?: PartnerAutoSaveResult;
  /**
   * Transient (never persisted): set only by GET /api/invoices/[id] on a draft
   * that a recurring schedule generated (lib/recurring/origin.ts). The composer
   * switches the issue-date fallback off and shows the banner for these drafts.
   */
  recurringOrigin?: { periodDate: string; templateId: string | null };
}

export interface InvoiceTotals {
  subtotal: number;
  vatTotal: number;
  totalAmount: number;
}

export function hasInvoiceNumber(invoice: Pick<Invoice, "invoiceNumber">): boolean {
  return invoice.invoiceNumber.trim().length > 0;
}

/**
 * Áfa tv. 169. § e) requires the buyer's name AND address on the invoice —
 * checked at finalization time (see lib/invoices/service.ts's
 * finalizeInvoice and lib/invoices/create-from-payload.ts). A draft may
 * still be missing these; only finalizing (or creating already-finalized
 * via the external API) is gated on this.
 */
export function hasBuyerAddress(
  invoice: Pick<Invoice, "clientName" | "clientZipCode" | "clientCity" | "clientAddress">
): boolean {
  return Boolean(
    invoice.clientName?.trim() &&
      invoice.clientZipCode?.trim() &&
      invoice.clientCity?.trim() &&
      invoice.clientAddress?.trim()
  );
}

/**
 * Whether hasBuyerAddress must hold before this invoice may be saved. A
 * proforma (díjbekérő) is never an accounting document under Áfa tv. 169. §
 * — it cannot be cancelled/corrected like a real invoice either (see
 * lib/invoices/service.ts's storno/modify guards) — so only a document
 * leaving "draft" for a real invoice-type document (invoice/advance/
 * storno/modify) requires the buyer address.
 */
export function requiresCompleteBuyerAddress(
  invoice: Pick<Invoice, "status" | "documentType">
): boolean {
  return invoice.status !== "draft" && invoice.documentType !== "proforma";
}
