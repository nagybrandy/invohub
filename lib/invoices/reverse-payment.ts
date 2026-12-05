// lib/invoices/reverse-payment.ts
// Pure core of "undo a payment" (used by reverseInvoicePayment in
// lib/invoices/service.ts for bank-match undo). markInvoicePaid is untouched.
import { deriveInvoiceStatusFromPayment } from "@/lib/invoices/payment-status";
import type { InvoiceStatus, PaymentMethod } from "@/lib/invoices/types";

const round2 = (n: number) => Math.round(n * 100) / 100;

export type PrePaymentSnapshot = {
  status: string;
  paidAmount: number;
  paidAt: string | null;
  paymentMethod: string | null;
};

export type ReverseResult =
  | {
      ok: true;
      patch: {
        status: InvoiceStatus;
        paidAmount: number;
        paidAt: string | undefined;
        paymentMethod: PaymentMethod | undefined;
      };
    }
  | { ok: false; reason: "cancelled" | "paid_amount_too_low" };

export function computeReversedPayment(
  current: {
    status: InvoiceStatus;
    paidAmount: number;
    paidAt?: string;
    paymentMethod?: PaymentMethod;
    dueDate: string;
  },
  totalAmount: number,
  amount: number,
  restore: PrePaymentSnapshot | undefined,
  now: Date = new Date()
): ReverseResult {
  if (current.status === "cancelled") return { ok: false, reason: "cancelled" };
  if (round2(current.paidAmount) < round2(amount) - 0.005) {
    return { ok: false, reason: "paid_amount_too_low" };
  }
  const paidAmount = Math.max(0, round2(current.paidAmount - amount));

  if (restore && round2(restore.paidAmount) === paidAmount) {
    return {
      ok: true,
      patch: {
        status: restore.status as InvoiceStatus,
        paidAmount,
        paidAt: restore.paidAt ?? undefined,
        paymentMethod: (restore.paymentMethod as PaymentMethod | null) ?? undefined,
      },
    };
  }
  return {
    ok: true,
    patch: {
      status: deriveInvoiceStatusFromPayment(totalAmount, paidAmount, current.dueDate, now),
      paidAmount,
      paidAt: paidAmount > 0 ? current.paidAt : undefined,
      paymentMethod: current.paymentMethod,
    },
  };
}
