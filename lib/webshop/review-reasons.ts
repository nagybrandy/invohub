// lib/webshop/review-reasons.ts
// Re-evaluates the stored review reasons of a webshop draft against the
// (possibly edited) invoice (spec §10.2 "Szerkesztés"). Pure.
//  - missingAddress / missingFulfillmentDate clear once the invoice has them;
//  - unknownVat / vatMismatch / totalMismatch clear once the draft was edited
//    after the link was last written (VAT is then the user's decision, totals
//    are no longer compared);
//  - companyProfileIncomplete / unsupportedOrder are never cleared by editing
//    the draft (finalize re-checks the profile anyway).
import { hasBuyerAddress, type Invoice } from "@/lib/invoices/types";
import type { ReasonCode, ReviewReason } from "@/lib/webshop/types";

const CLEARED_BY_EDIT: ReasonCode[] = ["unknownVat", "vatMismatch", "totalMismatch"];

export function refreshReasons(
  reasons: ReviewReason[],
  invoice: Invoice | null,
  linkUpdatedAt: string,
): ReviewReason[] {
  if (!invoice) return reasons;
  const edited = new Date(invoice.updatedAt).getTime() > new Date(linkUpdatedAt).getTime();
  return reasons.filter((reason) => {
    if (!reason.blocking) return true;
    if (reason.code === "missingAddress") return !hasBuyerAddress(invoice);
    if (reason.code === "missingFulfillmentDate") return !invoice.fulfillmentDate;
    if (CLEARED_BY_EDIT.includes(reason.code)) return !edited;
    return true;
  });
}

export function hasBlocking(reasons: ReviewReason[]): boolean {
  return reasons.some((r) => r.blocking);
}
