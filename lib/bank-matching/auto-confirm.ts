// lib/bank-matching/auto-confirm.ts
// The ONLY place that decides an automatic confirmation. Pure and set-level:
// the per-pair `autoFinalize` flag of the scorer knows nothing about other
// invoices or other transfers, so it is not enough.
//
// A pair is auto-confirmed only when ALL hold:
//  1. credit, same currency, amount === outstanding in minor units (no epsilon)
//     and the invoice has no earlier partial payment;
//  2. the invoice number is in the remittance (boundary-safe) and is a strong
//     one (>= 4 significant chars incl. a letter prefix);
//  3. exactly one open invoice number of the user is in the remittance;
//  4. no other transfer (this run or stored) cites the same invoice;
//  5. the transaction has no active match yet and the pair was never
//     rejected / undone by a human.
// Everything else goes to the review queue. Partial payments, overpayments,
// FX and multi-invoice transfers are never automatic.
import { isStrongInvoiceNumber, remittanceContainsInvoiceNumber } from "@/lib/bank-matching/normalize";

export { isStrongInvoiceNumber };

export type AutoTx = {
  id: string;
  /** Signed integer minor units (credits positive). */
  amountMinor: number;
  currency: string;
  remittance: string;
};

export type AutoInvoice = {
  id: string;
  invoiceNumber: string;
  currency: string;
  outstandingMinor: number;
  paidMinor: number;
  documentType: string;
  status: string;
};

export type AutoConfirmContext = {
  /** `${transactionId}|${invoiceId}` pairs a human rejected or undid. */
  blockedPairs: ReadonlySet<string>;
  /** Transactions that already carry a confirmed/auto match. */
  txWithActiveMatch: ReadonlySet<string>;
  /** Stored transactions (not in this run) that already point at an invoice. */
  storedCompetitors: Readonly<Record<string, string[]>>;
};

const OPEN_STATUSES = new Set(["sent", "unpaid", "overdue", "partially_paid"]);
const MATCHABLE_DOCS = new Set(["invoice", "advance"]);

/** Proformas, storno/modify documents, drafts, paid and cancelled are never matchable. */
export function isMatchableInvoiceKind(documentType: string, status: string): boolean {
  return MATCHABLE_DOCS.has(documentType) && OPEN_STATUSES.has(status);
}

export function isOpenInvoice(inv: AutoInvoice): boolean {
  return isMatchableInvoiceKind(inv.documentType, inv.status) && inv.outstandingMinor > 0;
}

/** Returns transactionId -> invoiceId for the pairs that may auto-confirm. */
export function decideAutoConfirm(
  transactions: readonly AutoTx[],
  invoices: readonly AutoInvoice[],
  ctx: AutoConfirmContext
): Map<string, string> {
  const open = invoices.filter(isOpenInvoice);

  // Which open invoices does each credit cite?
  const cites = new Map<string, AutoInvoice[]>();
  for (const t of transactions) {
    if (t.amountMinor <= 0) continue;
    cites.set(
      t.id,
      open.filter((i) => remittanceContainsInvoiceNumber(t.remittance, i.invoiceNumber))
    );
  }

  // Strict competition: any other credit citing the invoice blocks it,
  // whether or not its amount fits.
  const citers = new Map<string, Set<string>>();
  for (const [tId, list] of cites) {
    for (const i of list) {
      if (!citers.has(i.id)) citers.set(i.id, new Set());
      citers.get(i.id)!.add(tId);
    }
  }

  const out = new Map<string, string>();
  for (const t of transactions) {
    if (t.amountMinor <= 0 || ctx.txWithActiveMatch.has(t.id)) continue;
    const list = cites.get(t.id) ?? [];
    if (list.length !== 1) continue;
    const i = list[0];
    // Short / digits-only numbers are too easy to collide with: review only.
    if (!isStrongInvoiceNumber(i.invoiceNumber)) continue;
    if (t.currency !== i.currency) continue;
    if (t.amountMinor !== i.outstandingMinor || i.paidMinor !== 0) continue;
    if (ctx.blockedPairs.has(`${t.id}|${i.id}`)) continue;
    const runRivals = [...(citers.get(i.id) ?? [])].filter((id) => id !== t.id);
    if (runRivals.length > 0) continue;
    const stored = (ctx.storedCompetitors[i.id] ?? []).filter((id) => id !== t.id);
    if (stored.length > 0) continue;
    out.set(t.id, i.id);
  }
  return out;
}
