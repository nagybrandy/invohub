// lib/payments/online/public-view.ts
// What the public pay page (/pay?token=...) may show. Deliberately small: the
// token holder is the invoice's addressee, but a forwarded link must not leak
// addresses, tax numbers or line items.
import { calculateInvoiceTotals } from "@/lib/invoices/calculations";
import type { Invoice } from "@/lib/invoices/types";
import { onlinePayability, type OnlinePayabilityReason } from "@/lib/payments/online/eligibility";
import type { OnlineProvider } from "@/lib/payments/online/store";

export type PublicPayView = {
  sellerName: string;
  invoiceNumber: string;
  documentType: Invoice["documentType"];
  clientName: string;
  issueDate: string;
  dueDate: string;
  currency: string;
  total: number;
  /** What a card payment would charge now (0 when nothing is due). */
  amountDue: number;
  language: "hu" | "en";
  /** payable: the button works; paid: nothing to do; unavailable: see reason. */
  state: "payable" | "paid" | "unavailable";
  reason?: OnlinePayabilityReason | "providerUnavailable";
  /** Buttons to show when payable. */
  providers: OnlineProvider[];
};

export function buildPublicPayView(
  invoice: Invoice,
  sellerName: string,
  providers: OnlineProvider[]
): PublicPayView {
  const pay = onlinePayability(invoice);
  const base = {
    sellerName,
    invoiceNumber: invoice.invoiceNumber,
    documentType: invoice.documentType,
    clientName: invoice.clientName,
    issueDate: invoice.issueDate,
    dueDate: invoice.dueDate,
    currency: invoice.currency,
    total: calculateInvoiceTotals(invoice.lineItems).totalAmount,
    language: invoice.language === "hu" || !invoice.language ? ("hu" as const) : ("en" as const),
    providers: [] as OnlineProvider[],
  };
  if (!pay.ok) {
    const paid = pay.reason === "paid" || pay.reason === "nothingDue";
    return { ...base, amountDue: 0, state: paid ? "paid" : "unavailable", ...(paid ? {} : { reason: pay.reason }) };
  }
  if (providers.length === 0) return { ...base, amountDue: pay.amount, state: "unavailable", reason: "providerUnavailable" };
  return { ...base, amountDue: pay.amount, state: "payable", providers };
}
