import { assignDedupeKeys, dedupeKey, filterNewTransactions } from "@/lib/bank-import/dedupe";
import type { BankTransaction } from "@/lib/bank-import/types";

const base: BankTransaction = {
  bookingDate: "2026-11-03",
  valueDate: null,
  amount: "1500.00",
  currency: "HUF",
  counterpartyName: "Minta Kft.",
  counterpartyAccount: "HU42117730161111101800000000",
  remittanceUnstructured: "INV-1  Fizetés",
  remittanceStructured: null,
  bankRef: null,
  endToEndId: null,
};

describe("dedupeKey", () => {
  it("uses the bank ref when present", () => {
    expect(dedupeKey({ ...base, bankRef: "ABC" })).toBe("ref:|ABC");
  });

  it("falls back to a stable sha256 over the content", () => {
    const k = dedupeKey(base);
    expect(k).toMatch(/^h:[0-9a-f]{64}$/);
    expect(dedupeKey({ ...base })).toBe(k);
  });

  it("normalizes remittance, amount trailing zeros and account formatting", () => {
    const other = {
      ...base,
      amount: "1500",
      remittanceUnstructured: " inv-1 fizetés ",
      counterpartyAccount: "hu42 1177 3016 1111 1018 0000 0000",
    };
    expect(dedupeKey(other)).toBe(dedupeKey(base));
  });

  it("changes when amount, date, currency or account change", () => {
    const k = dedupeKey(base);
    expect(dedupeKey({ ...base, amount: "1500.01" })).not.toBe(k);
    expect(dedupeKey({ ...base, bookingDate: "2026-11-04" })).not.toBe(k);
    expect(dedupeKey({ ...base, currency: "EUR" })).not.toBe(k);
    expect(dedupeKey({ ...base, counterpartyAccount: null })).not.toBe(k);
  });
});

describe("assignDedupeKeys / filterNewTransactions", () => {
  it("keeps genuinely identical rows within one file distinct", () => {
    const keyed = assignDedupeKeys([base, base]);
    expect(new Set(keyed.map((k) => k.dedupeKey)).size).toBe(2);
  });

  it("importing the same file twice yields zero new items", () => {
    const file = [base, base, { ...base, bankRef: "X" }];
    const first = assignDedupeKeys(file);
    const existing = new Set(first.map((k) => k.dedupeKey));
    const second = filterNewTransactions(assignDedupeKeys(file), existing);
    expect(second.fresh).toHaveLength(0);
    expect(second.duplicates).toHaveLength(3);
    expect(filterNewTransactions(first, new Set()).fresh).toHaveLength(3);
  });
});
