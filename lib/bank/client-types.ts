// lib/bank/client-types.ts
// Response shapes of /api/bank/* as the UI consumes them (type-only imports of the server rows).
import type { EventRow, ImportRow, TxRow, TxStatus } from "@/lib/bank/types";

export type { TxRow, TxStatus, EventRow, ImportRow };

export type BankStatusCounts = Partial<Record<TxStatus, number>>;

export type BankCandidate = {
  matchId: string;
  invoice: {
    id: string;
    number: string;
    clientName: string;
    total: string;
    outstanding: string;
    dueDate: string;
    currency: string;
  };
  score: number;
  confidence: string;
  reasons: string[];
  decision: "pending" | "confirmed" | "rejected" | "auto" | "undone";
  kind: "full" | "partial" | "overpayment" | "split" | null;
};

export type BankTransactionDetail = {
  transaction: TxRow;
  candidates: BankCandidate[];
  whyReview: string[];
  events: EventRow[];
  /** Invoices the hint points at (other-currency hint only). */
  hintInvoices?: { id: string; number: string; currency: string; outstanding: string }[];
};

export type BankImportResult = {
  importId: string;
  counts: {
    total: number;
    new: number;
    duplicate: number;
    skipped: number;
    autoConfirmed: number;
    needsReview: number;
    unmatched: number;
    ignored: number;
  };
  skippedRows: { row: number; reason: string }[];
};

export type BankAllocation = { invoiceId: string; amount: string };
