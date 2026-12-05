// lib/bank-import/dedupe.ts
// Idempotent-import keys. The bank's own reference wins; otherwise a sha256
// over (date | amount | currency | counterpartyAccount | normalized remittance).
import { createHash } from "node:crypto";
import { normalizeAccount } from "@/lib/bank-import/account";
import type { BankTransaction } from "@/lib/bank-import/types";

export type KeyedBankTransaction = BankTransaction & { dedupeKey: string };

function canonicalAmount(amount: string): string {
  return amount.includes(".") ? amount.replace(/\.?0+$/, "") : amount;
}

function normalizeRemittance(tx: BankTransaction): string {
  return [tx.remittanceUnstructured, tx.remittanceStructured]
    .filter(Boolean)
    .join(" ")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

export function dedupeKey(tx: BankTransaction): string {
  const own = normalizeAccount(tx.ownAccount) ?? "";
  if (tx.bankRef) return `ref:${own}|${tx.bankRef}`;
  const material = [
    own,
    tx.bookingDate,
    canonicalAmount(tx.amount),
    tx.currency.toUpperCase(),
    normalizeAccount(tx.counterpartyAccount) ?? "",
    normalizeRemittance(tx),
  ].join("|");
  return `h:${createHash("sha256").update(material, "utf8").digest("hex")}`;
}

/**
 * Keys a whole file. Content-hashed rows that are identical within the file
 * (two same-day, same-amount payments) get an occurrence suffix so they stay
 * distinct, yet re-importing the same file reproduces the same keys.
 */
export function assignDedupeKeys(txs: BankTransaction[]): KeyedBankTransaction[] {
  const seen = new Map<string, number>();
  return txs.map((tx) => {
    const base = dedupeKey(tx);
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return { ...tx, dedupeKey: n === 1 ? base : `${base}#${n}` };
  });
}

export function filterNewTransactions(
  keyed: KeyedBankTransaction[],
  existingKeys: ReadonlySet<string>
): { fresh: KeyedBankTransaction[]; duplicates: KeyedBankTransaction[] } {
  const fresh: KeyedBankTransaction[] = [];
  const duplicates: KeyedBankTransaction[] = [];
  for (const tx of keyed) (existingKeys.has(tx.dedupeKey) ? duplicates : fresh).push(tx);
  return { fresh, duplicates };
}
