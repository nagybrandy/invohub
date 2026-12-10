// lib/receipts/types.ts
/** ISO-4217 code — same rule as InvoiceCurrency. */
export type ReceiptCurrency = string;

export type ReceiptPaymentMethod = "cash" | "card" | "transfer" | "voucher";

export const RECEIPT_PAYMENT_METHODS: ReceiptPaymentMethod[] = [
  "cash",
  "card",
  "transfer",
  "voucher",
];

export const HU_VAT_RATES = [27, 18, 5, 0] as const;
export type HuVatRate = (typeof HU_VAT_RATES)[number];

export type PublicReceiptView = {
  receiptNumber: string;
  clientName: string | null;
  totalAmount: number;
  currency: ReceiptCurrency;
  issuedAt: string;
  issuerName: string;
  /** Issuer's adószám — mandatory on a nyugta (Áfa tv. 173. § (1) c)). Null until set in Settings. */
  issuerTaxNumber: string | null;
  /** Issuer's address on one line ("1051 Budapest, Fő utca 1."); null until set in Settings. */
  issuerAddress: string | null;
  /** Language the receipt was issued in — the public page renders in it. */
  language?: "hu" | "en" | "de" | "fr" | "es";
  verified: true;
};
