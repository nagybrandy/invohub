// lib/invoices/advance-deduction.ts
// Pure logic for the végszámla (final invoice) that deducts previously
// invoiced előlegszámla(s). No DB access — persistence and the
// double-deduction guard live in lib/invoices/service.ts.
//
// Model: the final invoice is a normal `invoice` document. Its lines are the
// full consideration plus, per deducted advance and per VAT rate, ONE
// negative "deduction line" mirroring the advance's net amount (the VAT
// follows from the same rate, so the deduction's VAT is exactly the VAT the
// advance already declared). Totals, the per-rate VAT summary and the payable
// remainder therefore fall out of the ordinary line maths. Each deduction line
// carries an `advanceDeduction` snapshot that feeds the NAV <advanceData>.
import { createId } from "@/lib/id";
import { dueDateSpanDays } from "@/lib/invoices/convert-proforma";
import { documentLabels, type DocumentLocale } from "@/lib/invoices/document-labels";
import { lineItemGrossTotal, lineItemNetTotal } from "@/lib/invoices/calculations";
import { resolveExchangeRate } from "@/lib/invoices/exchange-rate";
import type { Invoice, InvoiceLineItem } from "@/lib/invoices/types";

/** "Előleg levonása – ELO-…" (hu) / "Advance deduction – …" (en). */
export function advanceDeductionLabel(advanceNumber: string, locale: DocumentLocale = "hu"): string {
  return documentLabels(locale).advanceDeduction.replace("{{number}}", advanceNumber);
}

/**
 * Date the advance was received — NAV <advancePaymentDate>. The recorded
 * payment date, else the advance's teljesítés date, else its issue date.
 */
export function advancePaymentDate(advance: Pick<Invoice, "paidAt" | "fulfillmentDate" | "issueDate">): string {
  return (advance.paidAt ?? advance.fulfillmentDate ?? advance.issueDate).slice(0, 10);
}

/** Lines of the full consideration (everything that is not an advance deduction). */
export function regularLines(lineItems: InvoiceLineItem[]): InvoiceLineItem[] {
  return lineItems.filter((item) => !item.advanceDeduction);
}

export function deductionLines(lineItems: InvoiceLineItem[]): InvoiceLineItem[] {
  return lineItems.filter((item) => !!item.advanceDeduction);
}

/** True when any line deducts an advance. */
export function hasAdvanceDeductions(lineItems: InvoiceLineItem[]): boolean {
  return lineItems.some((item) => !!item.advanceDeduction);
}

/**
 * Deduction lines for one advance: its net amount grouped by VAT treatment
 * (category + rate), negated. Quantity 1, unit price = -net, so a deduction's
 * VAT is exactly minus the advance's VAT at that rate.
 */
export function buildDeductionLines(advance: Invoice): InvoiceLineItem[] {
  const groups = new Map<string, { net: number; sample: InvoiceLineItem }>();
  for (const item of advance.lineItems) {
    const key = `${item.vatCategory}:${item.vatRate}`;
    const net = lineItemNetTotal(item);
    const existing = groups.get(key);
    if (existing) existing.net += net;
    else groups.set(key, { net, sample: item });
  }

  const rate = resolveExchangeRate(advance);
  const snapshot = {
    advanceInvoiceId: advance.id,
    advanceInvoiceNumber: advance.invoiceNumber,
    advancePaymentDate: advancePaymentDate(advance),
    // A foreign-currency advance is deducted at ITS OWN rate, never the final invoice's.
    advanceExchangeRate: rate.ok ? rate.rate : 1,
  };

  return Array.from(groups.values()).map(({ net, sample }) => ({
    id: createId(),
    description: advanceDeductionLabel(advance.invoiceNumber, "hu"),
    quantity: 1,
    unitPrice: -net,
    vatRate: sample.vatRate,
    vatCategory: sample.vatCategory,
    vatExemptionReason: sample.vatExemptionReason,
    advanceDeduction: { ...snapshot },
  }));
}

export type FinalInvoiceSummary = {
  /** Gross of the full consideration (before any deduction). */
  fullGross: number;
  /** One entry per deducted advance, gross negative, in line order. */
  deductions: { advanceInvoiceId: string; advanceInvoiceNumber: string; gross: number }[];
  /** Full consideration minus the deductions — the amount to pay. */
  payable: number;
};

/** null when no line deducts an advance (an ordinary invoice). */
export function summarizeFinalInvoice(lineItems: InvoiceLineItem[]): FinalInvoiceSummary | null {
  if (!hasAdvanceDeductions(lineItems)) return null;
  const fullGross = regularLines(lineItems).reduce((sum, item) => sum + lineItemGrossTotal(item), 0);
  const byAdvance = new Map<string, FinalInvoiceSummary["deductions"][number]>();
  for (const item of deductionLines(lineItems)) {
    const d = item.advanceDeduction!;
    const entry = byAdvance.get(d.advanceInvoiceId);
    if (entry) entry.gross += lineItemGrossTotal(item);
    else
      byAdvance.set(d.advanceInvoiceId, {
        advanceInvoiceId: d.advanceInvoiceId,
        advanceInvoiceNumber: d.advanceInvoiceNumber,
        gross: lineItemGrossTotal(item),
      });
  }
  const deductions = Array.from(byAdvance.values());
  return { fullGross, deductions, payable: fullGross + deductions.reduce((sum, d) => sum + d.gross, 0) };
}

export type AdvanceDeductibleResult =
  | { ok: true }
  | { ok: false; reason: "notAdvance" | "notIssued" | "currencyMismatch" | "partnerMismatch" };

const normalizeName = (name: string | undefined) => (name ?? "").trim().toLowerCase();

/**
 * Whether `advance` may be deducted on a final invoice for `target`: an issued
 * (numbered, not draft, not cancelled) előlegszámla of the same partner and
 * currency. The partner matches by linked client id when both sides have one,
 * by name otherwise.
 */
export function checkAdvanceDeductible(
  advance: Pick<Invoice, "documentType" | "status" | "invoiceNumber" | "currency" | "clientId" | "clientName">,
  target: { clientId?: string; clientName: string; currency: string }
): AdvanceDeductibleResult {
  if (advance.documentType !== "advance") return { ok: false, reason: "notAdvance" };
  if (advance.status === "draft" || advance.status === "cancelled" || !advance.invoiceNumber.trim()) {
    return { ok: false, reason: "notIssued" };
  }
  if (advance.currency !== target.currency) return { ok: false, reason: "currencyMismatch" };
  const samePartner =
    advance.clientId && target.clientId
      ? advance.clientId === target.clientId
      : normalizeName(advance.clientName) === normalizeName(target.clientName);
  if (!samePartner) return { ok: false, reason: "partnerMismatch" };
  return { ok: true };
}

function addDaysIso(dateIso: string, days: number): string {
  const result = new Date(Date.parse(`${dateIso}T00:00:00.000Z`) + days * 24 * 60 * 60 * 1000);
  return result.toISOString().slice(0, 10);
}

/**
 * Draft végszámla from one or more advances (all already validated as
 * deductible). The partner/currency/language come from the first advance and
 * its line items are copied as the editable starting point of the full
 * consideration; every advance then appends its (non-editable) deduction
 * lines. The HUF exchange rate of a foreign-currency final invoice is left
 * empty: it is the final invoice's own (autofilled from MNB on save), never
 * inherited from the advance.
 */
export function buildFinalInvoiceDraft(advances: Invoice[], today: string): Invoice {
  const first = advances[0];
  const now = new Date().toISOString();
  const span = dueDateSpanDays(first.issueDate, first.dueDate);
  const copied: InvoiceLineItem[] = regularLines(first.lineItems).map((item) => ({ ...item, id: createId() }));
  return {
    ...first,
    id: createId(),
    invoiceNumber: "",
    documentType: "invoice",
    status: "draft",
    issueDate: today,
    dueDate: addDaysIso(today, span),
    fulfillmentDate: undefined,
    exchangeRate: undefined,
    notes: undefined,
    lineItems: [...copied, ...advances.flatMap(buildDeductionLines)],
    paidAt: undefined,
    paidAmount: undefined,
    originalInvoiceId: undefined,
    modifiesInvoiceId: undefined,
    modificationIndex: undefined,
    convertedFromInvoiceId: undefined,
    createdAt: now,
    updatedAt: now,
  };
}
