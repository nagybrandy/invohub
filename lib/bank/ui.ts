// lib/bank/ui.ts
// Pure helpers for the bank screens. Amounts are decimal strings; arithmetic
// is on integer minor units (lib/bank/money), never floats.
import { fromMinor, toMinor } from "@/lib/bank/money";

/** What a one-click "Ez az" applies: the transfer, capped at what the invoice still owes. */
export function defaultApplied(txAmount: string, outstanding: string): string {
  return fromMinor(Math.min(toMinor(txAmount) ?? 0, toMinor(outstanding) ?? 0));
}

export function remainingAfter(outstanding: string, applied: string): string {
  return fromMinor(Math.max(0, (toMinor(outstanding) ?? 0) - (toMinor(applied) ?? 0)));
}

/** "1 234,5" -> "1234.50"; null when not a positive amount with <= 2 decimals. */
export function parseAmountInput(raw: string): string | null {
  const cleaned = raw.replace(/[\s ]/g, "").replace(",", ".");
  const minor = toMinor(cleaned);
  if (minor === null || minor <= 0) return null;
  return fromMinor(minor);
}

export function splitTotals(txAmount: string, parts: string[]): { allocated: string; left: string; over: boolean } {
  const allocated = parts.reduce((sum, p) => sum + (toMinor(p) ?? 0), 0);
  const total = toMinor(txAmount) ?? 0;
  return { allocated: fromMinor(allocated), left: fromMinor(Math.max(0, total - allocated)), over: allocated > total };
}

export type ImportErrorKind = "unknownFormat" | "unreadable" | "tooLarge" | "planFeature" | "generic";

export function importErrorKind(code: string | undefined): ImportErrorKind {
  if (code === "unknown_format") return "unknownFormat";
  if (code === "too_large") return "tooLarge";
  if (code === "unreadable_file") return "unreadable";
  if (code === "planFeatureNotIncluded") return "planFeature";
  return "generic";
}

export function allDuplicate(c: { total: number; new: number; duplicate: number }): boolean {
  return c.total > 0 && c.new === 0 && c.duplicate === c.total;
}

const REASON_KEYS: Record<string, string> = {
  amount_equal: "bank.reason.amountEqual",
  amount_near: "bank.reason.amountNear",
  invoice_number_in_remittance: "bank.reason.invoiceNumber",
  invoice_number_similar: "bank.reason.invoiceNumberSimilar",
  counterparty_exact: "bank.reason.nameExact",
  counterparty_similar: "bank.reason.nameSimilar",
  date_in_window: "bank.reason.dateInWindow",
  currency_differs: "bank.reason.currencyDiffers",
};

export function reasonKey(code: string): string | null {
  return REASON_KEYS[code] ?? null;
}

import { formatCurrency } from "@/lib/invoices/calculations";

/** "1234.50" + "HUF" -> localized currency string for display. */
export function formatBankAmount(amount: string, currency: string): string {
  return formatCurrency(Number(amount), currency as Parameters<typeof formatCurrency>[1]);
}
