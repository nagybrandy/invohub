// lib/invoices/final-invoice-handler.ts
// "Végszámla készítése" — orchestration shared by the session routes
// (app/api/invoices/[id]/final-invoice+api.ts, app/api/invoices/open-advances+api.ts).
// Creates a DRAFT final invoice from one or more issued advances (never
// numbers anything, never touches an advance) and lists the open advances a
// composer can offer. All reads are scoped to the caller's userId.
import { buildDeductionLines, buildFinalInvoiceDraft, checkAdvanceDeductible, summarizeFinalInvoice } from "@/lib/invoices/advance-deduction";
import { AdvanceDeductionError } from "@/lib/invoices/advance-guard";
import { findDeductedAdvanceIds, listOpenAdvances } from "@/lib/invoices/advance-store";
import { getInvoiceById, upsertInvoice } from "@/lib/invoices/service";
import type { Invoice, InvoiceLineItem } from "@/lib/invoices/types";

export type PerformCreateFinalInvoiceResult =
  | { ok: true; invoice: Invoice }
  | { ok: false; reason: "not_found" }
  | { ok: false; reason: "notAdvance" | "notIssued" | "currencyMismatch" | "partnerMismatch" }
  | { ok: false; reason: "already_deducted"; advanceInvoiceIds: string[] };

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * `advanceId` is the advance the user started from (its lines seed the draft);
 * `extraAdvanceIds` are further advances of the same partner and currency to
 * deduct as well.
 */
export async function performCreateFinalInvoice(
  userId: string,
  advanceId: string,
  extraAdvanceIds: string[] = []
): Promise<PerformCreateFinalInvoiceResult> {
  const first = await getInvoiceById(userId, advanceId);
  if (!first) return { ok: false, reason: "not_found" };

  const firstCheck = checkAdvanceDeductible(first, first);
  if (!firstCheck.ok) return { ok: false, reason: firstCheck.reason };

  const advances: Invoice[] = [first];
  for (const id of Array.from(new Set(extraAdvanceIds)).filter((id) => id !== advanceId)) {
    const extra = await getInvoiceById(userId, id);
    if (!extra) return { ok: false, reason: "not_found" };
    const check = checkAdvanceDeductible(extra, first);
    if (!check.ok) return { ok: false, reason: check.reason };
    advances.push(extra);
  }

  const ids = advances.map((advance) => advance.id);
  const deducted = await findDeductedAdvanceIds(userId, ids);
  if (deducted.size > 0) {
    return { ok: false, reason: "already_deducted", advanceInvoiceIds: ids.filter((id) => deducted.has(id)) };
  }

  try {
    const invoice = await upsertInvoice(userId, buildFinalInvoiceDraft(advances, todayIsoDate()));
    return { ok: true, invoice };
  } catch (error) {
    // The pre-check is check-then-act; the guard inside the save re-checks.
    if (error instanceof AdvanceDeductionError && error.code === "advanceAlreadyDeducted") {
      return { ok: false, reason: "already_deducted", advanceInvoiceIds: [error.advanceInvoiceId] };
    }
    throw error;
  }
}

export type OpenAdvanceOffer = {
  id: string;
  invoiceNumber: string;
  issueDate: string;
  currency: string;
  /** Gross of the advance — what a deduction takes off the payable amount. */
  gross: number;
  /** Ready-made, linked deduction lines for the composer to append. */
  deductionLines: InvoiceLineItem[];
};

export async function listOpenAdvanceOffers(
  userId: string,
  target: { clientId?: string; clientName: string; currency: string },
  exceptInvoiceId?: string
): Promise<OpenAdvanceOffer[]> {
  const advances = await listOpenAdvances(userId, target, exceptInvoiceId);
  return advances.map((advance) => {
    const deductionLines = buildDeductionLines(advance);
    return {
      id: advance.id,
      invoiceNumber: advance.invoiceNumber,
      issueDate: advance.issueDate,
      currency: advance.currency,
      gross: -(summarizeFinalInvoice(deductionLines)?.payable ?? 0),
      deductionLines,
    };
  });
}
