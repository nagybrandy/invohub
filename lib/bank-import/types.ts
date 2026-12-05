// lib/bank-import/types.ts
// Normalized bank statement line, independent of the source format
// (camt.053 / per-bank CSV). Pure data — no DB, no network.

export type BankTransaction = {
  /** Booking date, YYYY-MM-DD. */
  bookingDate: string;
  /** Value date, YYYY-MM-DD, when the source has one. */
  valueDate: string | null;
  /** Signed decimal string (credits positive, debits negative). Never a float. */
  amount: string;
  /** ISO 4217 code as given by the source (upper-cased). */
  currency: string;
  counterpartyName: string | null;
  /** IBAN, or HU BBAN as digits only (dashes/spaces stripped). */
  counterpartyAccount: string | null;
  remittanceUnstructured: string | null;
  /** Structured creditor reference (e.g. RF...). */
  remittanceStructured: string | null;
  /** The bank's own reference (AcctSvcrRef / NtryRef / CSV id). */
  bankRef: string | null;
  endToEndId: string | null;
  /** The user's own account the statement belongs to (IBAN/BBAN), when the source says. */
  ownAccount?: string | null;
  /** camt.053 RvslInd: informational only; the sign comes from CdtDbtInd. */
  reversal?: boolean;
};

export type SkippedRow = { row: number; reason: string };
