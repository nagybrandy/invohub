// lib/payments/online/eligibility.ts
// Which invoices a customer may pay online, and for how much.
// Pure: no DB, no Stripe. The amount is always the OUTSTANDING amount
// (total minus what is already recorded as paid), never a client-sent figure.
import { calculateInvoiceTotals } from "@/lib/invoices/calculations";
import type { Invoice } from "@/lib/invoices/types";

/** Currencies the online pay page accepts (all two-decimal in Stripe's API). */
export const ONLINE_PAYMENT_CURRENCIES = ["HUF", "EUR", "USD", "GBP", "CHF", "CZK", "PLN", "RON"] as const;

/** Statuses of an issued document that still waits for money. */
const PAYABLE_STATUSES = new Set(["sent", "unpaid", "overdue", "partially_paid", "proforma"]);
/** Storno and correction documents are never paid on their own. */
const PAYABLE_DOCUMENT_TYPES = new Set(["invoice", "proforma", "advance"]);

export type OnlinePayabilityReason = "paid" | "notIssued" | "cancelled" | "documentType" | "currency" | "nothingDue";

export type OnlinePayability =
  | { ok: true; amount: number; currency: string }
  | { ok: false; reason: OnlinePayabilityReason };

const round2 = (n: number) => Math.round(n * 100) / 100;

export function onlinePayability(
  invoice: Pick<Invoice, "status" | "documentType" | "currency" | "lineItems" | "paidAmount">
): OnlinePayability {
  if (invoice.status === "paid") return { ok: false, reason: "paid" };
  if (invoice.status === "cancelled") return { ok: false, reason: "cancelled" };
  if (invoice.status === "draft") return { ok: false, reason: "notIssued" };
  if (!PAYABLE_DOCUMENT_TYPES.has(invoice.documentType ?? "invoice")) return { ok: false, reason: "documentType" };
  if (!PAYABLE_STATUSES.has(invoice.status)) return { ok: false, reason: "notIssued" };
  const currency = (invoice.currency || "HUF").toUpperCase();
  if (!(ONLINE_PAYMENT_CURRENCIES as readonly string[]).includes(currency)) return { ok: false, reason: "currency" };
  const total = calculateInvoiceTotals(invoice.lineItems).totalAmount;
  const outstanding = round2(total - (invoice.paidAmount ?? 0));
  if (!(outstanding > 0)) return { ok: false, reason: "nothingDue" };
  return { ok: true, amount: outstanding, currency };
}

/**
 * Amount in Stripe's API units. Every currency in ONLINE_PAYMENT_CURRENCIES is
 * sent with two decimals — HUF included (Stripe charges HUF as two-decimal;
 * only payouts are whole forints), so 9 505 Ft is 950500.
 */
export function toStripeAmount(amount: number, currency: string): number {
  if (!(ONLINE_PAYMENT_CURRENCIES as readonly string[]).includes(currency.toUpperCase())) {
    throw new Error(`Unsupported online payment currency: ${currency}`);
  }
  return Math.round(amount * 100);
}
