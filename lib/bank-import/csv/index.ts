// lib/bank-import/csv/index.ts
// Bank CSV statement parsing: generic reader + per-bank column mappings.
import { normalizeAccount } from "@/lib/bank-import/account";
import { normalizeDecimal } from "@/lib/bank-import/decimal";
import type { BankTransaction, SkippedRow } from "@/lib/bank-import/types";
import { BANK_MAPPINGS, normalizeHeader, type BankId, type CsvMapping } from "./mappings";
import { parseCsv } from "./reader";

export { BANK_MAPPINGS } from "./mappings";
export type { BankId, CsvMapping } from "./mappings";
export { parseCsv } from "./reader";

/** Auto-detects a bank from its header row; only verified formats can match. */
export function detectBankFormat(headers: string[]): BankId | null {
  const have = new Set(headers.map(normalizeHeader));
  const hits = Object.values(BANK_MAPPINGS).filter(
    (m) => m.detect.length > 0 && m.detect.every((h) => have.has(h))
  );
  return hits.length === 1 ? hits[0].bank : null;
}

/** Returns YYYY-MM-DD or null. Accepts ISO, 2026.11.03., 03.11.2026, 05-11-2026, with optional time. */
export function normalizeDate(raw: string): string | null {
  const s = raw.trim();
  let y: string, mo: string, d: string;
  let m = /^(\d{4})\D?(\d{1,2})\D?(\d{1,2})(?!\d)/.exec(s);
  if (m) [, y, mo, d] = m;
  else {
    m = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})/.exec(s);
    if (!m) return null;
    [, d, mo, y] = m;
  }
  const mi = Number(mo);
  const di = Number(d);
  if (mi < 1 || mi > 12 || di < 1 || di > 31) return null;
  return `${y}-${String(mi).padStart(2, "0")}-${String(di).padStart(2, "0")}`;
}

function indexOfAny(headers: string[], aliases: string[] | undefined): number[] {
  if (!aliases) return [];
  const norm = headers.map(normalizeHeader);
  return aliases.map((a) => norm.indexOf(normalizeHeader(a))).filter((i) => i >= 0);
}

export type ParsedBankCsv = {
  bank: BankId;
  verified: boolean;
  transactions: BankTransaction[];
  skipped: SkippedRow[];
};

export function parseBankCsv(text: string, bank?: BankId): ParsedBankCsv {
  const rows = parseCsv(text);
  if (rows.length === 0) throw new Error("Empty CSV file");
  const headers = rows[0];
  const id = bank ?? detectBankFormat(headers);
  if (!id) throw new Error("Could not detect the CSV format; choose the bank explicitly");
  const mapping: CsvMapping = BANK_MAPPINGS[id];

  const c = mapping.columns;
  // Headerless export (e.g. OTP's classic CSV): the first row is data and the
  // columns come from fixed positions.
  const headerless =
    !!mapping.positional &&
    (!indexOfAny(headers, c.bookingDate).length || !indexOfAny(headers, c.amount).length);
  const col = (aliases?: string[], field?: keyof typeof c): number[] =>
    headerless ? (field ? mapping.positional?.[field] ?? [] : []) : indexOfAny(headers, aliases);
  const first = <T,>(cells: string[], idxs: number[]): string | null => {
    for (const i of idxs) {
      const v = cells[i]?.trim();
      if (v) return v;
    }
    return null;
  };

  const dateIdx = col(c.bookingDate, "bookingDate");
  const amountIdx = col(c.amount, "amount");
  if (!dateIdx.length || !amountIdx.length) {
    throw new Error(`CSV is missing the booking date or amount column for ${mapping.label}`);
  }
  const valueIdx = col(c.valueDate, "valueDate");
  const currencyIdx = col(c.currency, "currency");
  const nameIdx = col(c.counterpartyName, "counterpartyName");
  const acctIdx = col(c.counterpartyAccount, "counterpartyAccount");
  const rmtIdx = col(c.remittance, "remittance");
  const refIdx = col(c.bankRef, "bankRef");
  const e2eIdx = col(c.endToEndId, "endToEndId");
  const filterIdx = mapping.rowFilter ? col([mapping.rowFilter.column]) : [];

  const transactions: BankTransaction[] = [];
  const skipped: SkippedRow[] = [];

  const firstData = headerless ? 0 : 1;
  rows.slice(firstData).forEach((cells, i) => {
    const rowNo = i + firstData + 1;
    if (mapping.rowFilter && filterIdx.length) {
      const v = first(cells, filterIdx) ?? "";
      if (v.toUpperCase() !== mapping.rowFilter.equals.toUpperCase()) return;
    }
    const date = normalizeDate(first(cells, dateIdx) ?? "");
    if (!date) return void skipped.push({ row: rowNo, reason: "invalid booking date" });
    const amount = normalizeDecimal(first(cells, amountIdx) ?? "", {
      decimalSeparator: mapping.decimalSeparator,
    });
    if (amount === null) return void skipped.push({ row: rowNo, reason: "invalid amount" });
    const currency = (first(cells, currencyIdx) ?? mapping.defaultCurrency ?? "").toUpperCase();
    if (!currency) return void skipped.push({ row: rowNo, reason: "missing currency" });
    const valueRaw = first(cells, valueIdx);

    transactions.push({
      bookingDate: date,
      valueDate: valueRaw ? normalizeDate(valueRaw) : null,
      amount,
      currency,
      counterpartyName: first(cells, nameIdx),
      counterpartyAccount: normalizeAccount(first(cells, acctIdx)),
      remittanceUnstructured: first(cells, rmtIdx),
      remittanceStructured: null,
      bankRef: first(cells, refIdx),
      endToEndId: first(cells, e2eIdx),
    });
  });

  return { bank: id, verified: mapping.verified, transactions, skipped };
}
