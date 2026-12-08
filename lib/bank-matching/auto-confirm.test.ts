import {
  decideAutoConfirm,
  isMatchableInvoiceKind,
  isStrongInvoiceNumber,
  type AutoConfirmContext,
  type AutoInvoice,
  type AutoTx,
} from "@/lib/bank-matching/auto-confirm";
import { remittanceContainsInvoiceNumber, remittanceHasSimilarInvoiceNumber } from "@/lib/bank-matching/normalize";

const inv = (over: Partial<AutoInvoice> = {}): AutoInvoice => ({
  id: "i1",
  invoiceNumber: "INV-2026-0014",
  currency: "HUF",
  outstandingMinor: 12700000,
  paidMinor: 0,
  documentType: "invoice",
  status: "sent",
  ...over,
});
const tx = (over: Partial<AutoTx> = {}): AutoTx => ({
  id: "t1",
  amountMinor: 12700000,
  currency: "HUF",
  remittance: "INV-2026-0014 fizetes",
  ...over,
});
const ctx = (over: Partial<AutoConfirmContext> = {}): AutoConfirmContext => ({
  blockedPairs: new Set(),
  txWithActiveMatch: new Set(),
  storedCompetitors: {},
  ...over,
});
const run = (txs: AutoTx[], invs: AutoInvoice[], c = ctx()) => decideAutoConfirm(txs, invs, c);

describe("decideAutoConfirm", () => {
  it("confirms the one exact, unambiguous pair", () => {
    expect([...run([tx()], [inv()])]).toEqual([["t1", "i1"]]);
  });

  it("never auto-confirms on a typo'd invoice number, even with the exact amount", () => {
    const i147 = inv({ invoiceNumber: "INV-2026-0147" });
    // Sanity: these remittances really are "similar" to the invoice number.
    expect(remittanceHasSimilarInvoiceNumber("INV-2026-0174 fizetes", "INV-2026-0147")).toBe(true);
    expect(remittanceHasSimilarInvoiceNumber("szamla 0147", "INV-2026-0147")).toBe(true);
    expect(run([tx({ remittance: "INV-2026-0174 fizetes" })], [i147]).size).toBe(0);
    expect(run([tx({ remittance: "szamla 0147" })], [i147]).size).toBe(0);
  });

  it.each([
    ["amount off by one minor unit", { tx: tx({ amountMinor: 12700001 }) }],
    ["underpayment", { tx: tx({ amountMinor: 100 }) }],
    ["overpayment", { tx: tx({ amountMinor: 99999999 }) }],
    ["currency differs", { tx: tx({ currency: "EUR" }) }],
    ["prior partial payment", { invoice: inv({ paidMinor: 100, outstandingMinor: 12700000 }) }],
    ["no number in remittance", { tx: tx({ remittance: "atutalas" }) }],
    ["number only as substring of a longer one", { tx: tx({ remittance: "INV-2026-00147" }) }],
    ["negative amount", { tx: tx({ amountMinor: -12700000 }) }],
    ["proforma document", { invoice: inv({ documentType: "proforma" }) }],
    ["storno document", { invoice: inv({ documentType: "storno" }) }],
    ["modify document", { invoice: inv({ documentType: "modify" }) }],
    ["cancelled", { invoice: inv({ status: "cancelled" }) }],
    ["draft", { invoice: inv({ status: "draft" }) }],
    ["paid", { invoice: inv({ status: "paid" }) }],
    ["proforma status", { invoice: inv({ status: "proforma" }) }],
    ["nothing outstanding", { invoice: inv({ outstandingMinor: 0 }) }],
  ])("returns nothing: %s", (_name, o: { tx?: AutoTx; invoice?: AutoInvoice }) => {
    expect(run([o.tx ?? tx()], [o.invoice ?? inv()]).size).toBe(0);
  });

  it.each(["7", "A1", "2026/14", "0014", "12345"])("short or digits-only invoice number %s never auto-confirms", (n) => {
    expect(run([tx({ remittance: `szamla ${n}` })], [inv({ invoiceNumber: n })]).size).toBe(0);
  });

  it("a weak number still counts as cited, so it blocks a strong one in the same remittance", () => {
    const weak = inv({ id: "w", invoiceNumber: "7" });
    expect(run([tx({ remittance: "INV-2026-0014 7" })], [inv(), weak]).size).toBe(0);
  });

  it("two open invoice numbers in one remittance -> review", () => {
    const second = inv({ id: "i2", invoiceNumber: "INV-2026-0015" });
    const t = tx({ remittance: "INV-2026-0014 INV-2026-0015" });
    expect(run([t], [inv(), second]).size).toBe(0);
  });

  it("an equal-amount sibling whose number is not cited does not block", () => {
    const sibling = inv({ id: "i2", invoiceNumber: "INV-2026-0099" });
    expect([...run([tx()], [inv(), sibling])]).toEqual([["t1", "i1"]]);
  });

  it("two transactions citing one invoice -> both review", () => {
    expect(run([tx(), tx({ id: "t2" })], [inv()]).size).toBe(0);
  });

  it("a stored competing transaction blocks", () => {
    expect(run([tx()], [inv()], ctx({ storedCompetitors: { i1: ["t0"] } })).size).toBe(0);
    // the transaction itself is not its own competitor
    expect(run([tx()], [inv()], ctx({ storedCompetitors: { i1: ["t1"] } })).size).toBe(1);
  });

  it("a pair a human rejected or undid is never auto", () => {
    expect(run([tx()], [inv()], ctx({ blockedPairs: new Set(["t1|i1"]) })).size).toBe(0);
  });

  it("a transaction that already has an active match is not re-decided", () => {
    expect(run([tx()], [inv()], ctx({ txWithActiveMatch: new Set(["t1"]) })).size).toBe(0);
  });

  it("only invoice and advance documents in open statuses are matchable", () => {
    expect(isMatchableInvoiceKind("invoice", "sent")).toBe(true);
    expect(isMatchableInvoiceKind("advance", "overdue")).toBe(true);
    expect(isMatchableInvoiceKind("invoice", "partially_paid")).toBe(true);
    expect(isMatchableInvoiceKind("proforma", "sent")).toBe(false);
    expect(isMatchableInvoiceKind("invoice", "cancelled")).toBe(false);
  });
});

// ---- property tests: seeded generator, plain jest -----------------------

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}
const pick = <T,>(r: () => number, xs: T[]): T => xs[Math.floor(r() * xs.length)];

function gen(seed: number) {
  const r = rng(seed);
  const nInv = 1 + Math.floor(r() * 5);
  const nums = ["INV-1", "INV-12", "INV-2026-0014", "INV-2026-00147", "A/0001", "A/00011", "7", "2026/14", "0014"];
  const invoices: AutoInvoice[] = Array.from({ length: nInv }, (_, k) => ({
    id: `i${k}`,
    invoiceNumber: pick(r, nums) + (r() < 0.5 ? "" : `-${k}`),
    currency: pick(r, ["HUF", "EUR"]),
    outstandingMinor: pick(r, [10000, 12700000, 5000]),
    paidMinor: pick(r, [0, 0, 0, 100]),
    documentType: pick(r, ["invoice", "invoice", "invoice", "proforma", "storno", "advance"]),
    status: pick(r, ["sent", "sent", "overdue", "paid", "cancelled", "partially_paid", "draft"]),
  }));
  const nTx = 1 + Math.floor(r() * 6);
  const transactions: AutoTx[] = Array.from({ length: nTx }, (_, k) => {
    const target = pick(r, invoices);
    const second = pick(r, invoices);
    const remit = [
      pick(r, [target.invoiceNumber, target.invoiceNumber.toLowerCase(), "nothing"]),
      r() < 0.3 ? second.invoiceNumber : "",
    ].join(" ");
    return {
      id: `t${k}`,
      amountMinor: r() < 0.7 ? target.outstandingMinor : pick(r, [10000, -10000, 12700001, 0]),
      currency: r() < 0.85 ? target.currency : pick(r, ["HUF", "EUR"]),
      remittance: remit,
    };
  });
  return { invoices, transactions };
}

describe("decideAutoConfirm properties (seeded, 800 cases)", () => {
  const cases = Array.from({ length: 800 }, (_, i) => gen(i + 1));
  const containsNum = remittanceContainsInvoiceNumber;

  it("every returned pair satisfies all gate rules", () => {
    for (const { invoices, transactions } of cases) {
      const out = run(transactions, invoices);
      for (const [tId, iId] of out) {
        const t = transactions.find((x) => x.id === tId)!;
        const i = invoices.find((x) => x.id === iId)!;
        expect(isMatchableInvoiceKind(i.documentType, i.status)).toBe(true);
        expect(t.amountMinor).toBe(i.outstandingMinor);
        expect(t.amountMinor).toBeGreaterThan(0);
        expect(t.currency).toBe(i.currency);
        expect(i.paidMinor).toBe(0);
        expect(containsNum(t.remittance, i.invoiceNumber)).toBe(true);
        expect(isStrongInvoiceNumber(i.invoiceNumber)).toBe(true);
        const cited = invoices.filter(
          (o) => isMatchableInvoiceKind(o.documentType, o.status) && o.outstandingMinor > 0 && containsNum(t.remittance, o.invoiceNumber)
        );
        expect(cited.map((c) => c.id)).toEqual([iId]);
      }
    }
  });

  it("no invoice and no transaction appears twice", () => {
    for (const { invoices, transactions } of cases) {
      const out = run(transactions, invoices);
      expect(new Set(out.values()).size).toBe(out.size);
    }
  });

  it("is order independent", () => {
    for (const { invoices, transactions } of cases) {
      const a = [...run(transactions, invoices)].sort();
      const b = [...run([...transactions].reverse(), [...invoices].reverse())].sort();
      expect(b).toEqual(a);
    }
  });

  it("adding a competing transaction blocks every confirmation of that invoice", () => {
    for (const { invoices, transactions } of cases) {
      const out = run(transactions, invoices);
      for (const [, iId] of out) {
        const i = invoices.find((x) => x.id === iId)!;
        const rival: AutoTx = { id: "rival", amountMinor: 1, currency: i.currency, remittance: i.invoiceNumber };
        const after = run([...transactions, rival], invoices);
        expect([...after.values()]).not.toContain(iId);
      }
    }
  });

  it("changing the amount of a confirmed transaction removes the confirmation", () => {
    for (const { invoices, transactions } of cases) {
      const out = run(transactions, invoices);
      for (const [tId] of out) {
        for (const delta of [-1, 1, 100]) {
          const mutated = transactions.map((t) => (t.id === tId ? { ...t, amountMinor: t.amountMinor + delta } : t));
          expect(run(mutated, invoices).has(tId)).toBe(false);
        }
      }
    }
  });

  it("adding a second open invoice cited in the remittance blocks it", () => {
    for (const { invoices, transactions } of cases) {
      const out = run(transactions, invoices);
      for (const [tId] of out) {
        const t = transactions.find((x) => x.id === tId)!;
        const extra = inv({ id: "extra", invoiceNumber: "ZZ-9", currency: t.currency });
        const withRef = transactions.map((x) => (x.id === tId ? { ...x, remittance: `${x.remittance} ZZ-9` } : x));
        expect(run(withRef, [...invoices, extra]).has(tId)).toBe(false);
      }
    }
  });
});
