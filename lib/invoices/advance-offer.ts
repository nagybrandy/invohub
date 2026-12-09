// lib/invoices/advance-offer.ts
// Wire type of GET /api/invoices/open-advances — client-safe (no server imports).
import type { InvoiceLineItem } from "@/lib/invoices/types";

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
