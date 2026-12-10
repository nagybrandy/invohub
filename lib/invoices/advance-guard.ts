// lib/invoices/advance-guard.ts
// Server-side integrity of a végszámla's deduction lines. The composer sends
// whatever lines it holds, so on save every deduction is re-derived from the
// stored advance (user-scoped load => another account's advance is simply
// "not found") and checked: issued, same partner and currency, and not
// already deducted by another live final invoice. Pure given its two
// dependencies, so service.ts injects the DB-backed ones and tests inject fakes
// (and there is no import cycle with service.ts).
import { buildDeductionLines, checkAdvanceDeductible, deductionLines, regularLines } from "@/lib/invoices/advance-deduction";
import type { Invoice, InvoiceLineItem } from "@/lib/invoices/types";

export type AdvanceDeductionErrorCode = "advanceNotFound" | "advanceNotDeductible" | "advanceAlreadyDeducted";

export class AdvanceDeductionError extends Error {
  readonly code: AdvanceDeductionErrorCode;
  readonly advanceInvoiceId: string;

  constructor(code: AdvanceDeductionErrorCode, advanceInvoiceId: string) {
    super(`Advance deduction refused (${code}) for advance invoice ${advanceInvoiceId}.`);
    this.name = "AdvanceDeductionError";
    this.code = code;
    this.advanceInvoiceId = advanceInvoiceId;
  }
}

/** HTTP shape of a refused deduction, shared by every route that saves an invoice. */
export function advanceDeductionErrorResponse(error: AdvanceDeductionError): {
  status: number;
  body: { error: string; code: AdvanceDeductionErrorCode; advanceInvoiceId: string };
} {
  return {
    status: error.code === "advanceAlreadyDeducted" ? 409 : 422,
    body: { error: error.message, code: error.code, advanceInvoiceId: error.advanceInvoiceId },
  };
}

export type AdvanceGuardDeps = {
  /** The user's own invoice by id, or null (also null for another account's). */
  loadAdvance: (id: string) => Promise<Invoice | null>;
  /** Of `advanceIds`, those deducted by a live (non-cancelled) final invoice other than `exceptInvoiceId`. */
  findDeducted: (advanceIds: string[], exceptInvoiceId: string) => Promise<Set<string>>;
};

/**
 * Returns the invoice's line items with every deduction line rebuilt from its
 * advance (full-consideration lines unchanged and first); throws
 * AdvanceDeductionError when any deduction is not allowed. An invoice with no
 * deduction lines is returned as-is without touching the deps.
 */
export async function resolveAdvanceDeductions(
  invoice: Pick<Invoice, "id" | "documentType" | "clientId" | "clientName" | "clientTaxNumber" | "currency" | "lineItems">,
  deps: AdvanceGuardDeps
): Promise<InvoiceLineItem[]> {
  const submitted = deductionLines(invoice.lineItems);
  if (submitted.length === 0) return invoice.lineItems;

  const advanceIds = Array.from(new Set(submitted.map((line) => line.advanceDeduction!.advanceInvoiceId)));

  const advances: Invoice[] = [];
  for (const id of advanceIds) {
    const advance = await deps.loadAdvance(id);
    if (!advance) throw new AdvanceDeductionError("advanceNotFound", id);
    // Only a plain számla deducts advances (a storno of a final invoice
    // mirrors its lines but is never saved through this guard).
    const check =
      invoice.documentType === "invoice"
        ? checkAdvanceDeductible(advance, invoice)
        : ({ ok: false } as const);
    if (!check.ok) throw new AdvanceDeductionError("advanceNotDeductible", id);
    advances.push(advance);
  }

  const alreadyDeducted = await deps.findDeducted(advanceIds, invoice.id);
  const clash = advanceIds.find((id) => alreadyDeducted.has(id));
  if (clash) throw new AdvanceDeductionError("advanceAlreadyDeducted", clash);

  return [...regularLines(invoice.lineItems), ...advances.flatMap(buildDeductionLines)];
}

/**
 * A storno / helyesbítő of a final invoice mirrors its deduction lines
 * (reversed and, for a helyesbítő, copied). Nothing the client sends about a
 * deduction is trusted: every deduction line must match one of the ORIGINAL's
 * deduction lines (same advance, amount, VAT treatment, quantity +/-1), and
 * its snapshot is overwritten with the original's. Anything else — an advance
 * the original never deducted, altered amounts, a bumped quantity, or no
 * original at all — throws AdvanceDeductionError("advanceNotDeductible").
 */
export function resolveMirroredDeductions(
  invoice: Pick<Invoice, "lineItems">,
  original: Pick<Invoice, "lineItems"> | null
): InvoiceLineItem[] {
  const originals = original ? deductionLines(original.lineItems) : [];
  return invoice.lineItems.map((line) => {
    const claimed = line.advanceDeduction;
    if (!claimed) return line;
    const match = originals.find(
      (o) =>
        o.advanceDeduction!.advanceInvoiceId === claimed.advanceInvoiceId &&
        o.unitPrice === line.unitPrice &&
        o.vatRate === line.vatRate &&
        o.vatCategory === line.vatCategory
    );
    if (!match || Math.abs(line.quantity) !== 1) {
      throw new AdvanceDeductionError("advanceNotDeductible", claimed.advanceInvoiceId);
    }
    return { ...line, advanceDeduction: { ...match.advanceDeduction! } };
  });
}
