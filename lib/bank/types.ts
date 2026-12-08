// lib/bank/types.ts
// Row shapes and dependency seams for the bank reconciliation service.
// The service (lib/bank/reconcile.ts) only talks to these interfaces, so it is
// unit-tested with an in-memory fake and wired to Drizzle in lib/bank/deps.ts.

export type TxStatus = "unmatched" | "needs_review" | "auto_confirmed" | "confirmed" | "ignored";
export type MatchDecision = "pending" | "confirmed" | "rejected" | "auto" | "undone";
export type MatchKind = "full" | "partial" | "overpayment" | "split";
export type EventAction =
  | "imported"
  | "auto_confirmed"
  | "confirmed"
  | "rejected"
  | "ignored"
  | "restored"
  | "undone"
  /** Written AFTER a rolled-back attempt, outside the rolled-back transaction. */
  | "payment_failed"
  | "undo_failed";

export type TxRow = {
  id: string;
  userId: string;
  importId: string | null;
  source: "file" | "provider";
  dedupeKey: string;
  ownAccount: string;
  bookingDate: string;
  valueDate: string | null;
  /** Signed decimal string. */
  amount: string;
  currency: string;
  counterpartyName: string | null;
  counterpartyAccount: string | null;
  remittanceUnstructured: string | null;
  remittanceStructured: string | null;
  bankRef: string | null;
  endToEndId: string | null;
  status: TxStatus;
  ignoreReason: "debit" | "user" | null;
  unallocatedAmount: string | null;
  hint: "referencesProforma" | "referencesCancelled" | "referencesOtherCurrency" | null;
};

export type MatchRow = {
  id: string;
  userId: string;
  transactionId: string;
  invoiceId: string;
  confidence: string;
  score: number;
  decision: MatchDecision;
  decidedByUserId: string | null;
  decidedAt: string | null;
  appliedAmount: string | null;
  appliedCurrency: string | null;
  kind: MatchKind | null;
  reasons: string | null;
  matcherVersion: string | null;
  prevInvoiceStatus: string | null;
  prevPaidAmount: string | null;
  prevPaidAt: string | null;
  prevPaymentMethod: string | null;
  undoneAt: string | null;
  undoneByUserId: string | null;
};

export type EventRow = {
  id: string;
  userId: string;
  transactionId: string;
  matchId: string | null;
  invoiceId: string | null;
  action: EventAction;
  actor: "system" | "user";
  actorUserId: string | null;
  detail: string | null;
  createdAt: string;
};

export type ImportRow = {
  id: string;
  userId: string;
  format: "camt053" | "csv";
  bank: string | null;
  fileName: string | null;
  totalCount: number;
  newCount: number;
  duplicateCount: number;
};

/** The slice of an invoice the bank service needs (minor units, 2 decimals). */
export type BankInvoice = {
  id: string;
  invoiceNumber: string;
  clientName: string;
  documentType: string;
  status: string;
  currency: string;
  issueDate: string;
  dueDate: string;
  totalMinor: number;
  paidMinor: number;
  paidAt: string | null;
  paymentMethod: string | null;
};

export type MatchPatch = Partial<Omit<MatchRow, "id" | "userId" | "transactionId" | "invoiceId">>;
export type TxPatch = Partial<
  Pick<TxRow, "status" | "ignoreReason" | "unallocatedAmount" | "hint"> & {
    ignoredAt: string | null;
    ignoredByUserId: string | null;
  }
>;

export interface BankRepo {
  insertImport(row: ImportRow): Promise<void>;
  updateImport(userId: string, id: string, counts: Pick<ImportRow, "totalCount" | "newCount" | "duplicateCount">): Promise<void>;
  /** Inserts rows; rows violating the (user, own_account, dedupe_key) unique index are skipped. Returns inserted ids. */
  insertTransactions(rows: TxRow[]): Promise<string[]>;
  getTransaction(userId: string, id: string): Promise<TxRow | null>;
  listTransactions(
    userId: string,
    filter?: { statuses?: TxStatus[]; ids?: string[]; importId?: string; offset?: number; limit?: number }
  ): Promise<TxRow[]>;
  countByStatus(userId: string): Promise<Partial<Record<TxStatus, number>>>;
  listImports(userId: string): Promise<(ImportRow & { createdAt: string })[]>;
  updateTransaction(userId: string, id: string, patch: TxPatch): Promise<void>;
  /** UPDATE ... WHERE id = ? AND user_id = ? AND status IN (from). True when exactly one row changed. */
  claimTransactionStatus(userId: string, id: string, from: TxStatus[], to: TxStatus): Promise<boolean>;
  listMatches(userId: string, filter?: { transactionId?: string }): Promise<MatchRow[]>;
  getMatch(userId: string, id: string): Promise<MatchRow | null>;
  insertMatch(row: MatchRow): Promise<void>;
  /** UPDATE ... WHERE id = ? AND user_id = ? AND decision IN (from). True when a row changed. */
  updateMatchGuarded(userId: string, id: string, from: MatchDecision[], patch: MatchPatch): Promise<boolean>;
  insertEvent(row: EventRow): Promise<void>;
  listEvents(userId: string, transactionId: string): Promise<EventRow[]>;
}

export type ReverseOutcome =
  | { ok: true }
  | { ok: false; reason: "not_found" | "cancelled" | "paid_amount_too_low" };

export interface BankDeps {
  repo: BankRepo;
  /** All invoices of the account, with totals in minor units. */
  loadInvoices(userId: string): Promise<BankInvoice[]>;
  /** Records a payment; resolves false when the invoice does not exist. */
  markPaid(userId: string, invoiceId: string, input: { paidAmountMinor: number; paidAt: string }): Promise<boolean>;
  reversePayment(
    userId: string,
    invoiceId: string,
    input: {
      amountMinor: number;
      restore?: { status: string; paidAmountMinor: number; paidAt: string | null; paymentMethod: string | null };
    }
  ): Promise<ReverseOutcome>;
  /**
   * Runs `fn` atomically: everything it writes through the deps it receives
   * commits together or not at all (a throw rolls it all back). Invoice rows
   * it locks via lockInvoices stay locked until the end.
   */
  transaction<T>(fn: (deps: BankDeps) => Promise<T>): Promise<T>;
  /** Fresh copies of the invoices, row-locked (FOR UPDATE) when called inside `transaction`. */
  lockInvoices(userId: string, ids: string[]): Promise<BankInvoice[]>;
  newId(): string;
  now(): Date;
}

export class BankError extends Error {
  constructor(
    public code:
      | "not_found"
      | "conflict"
      | "invalid"
      | "invoice_changed"
      | "payment_failed"
      | "unknown_format"
      | "unreadable_file"
      | "too_large",
    public status: number,
    message?: string
  ) {
    super(message ?? code);
  }
}
