// lib/bank-matching/normalize.test.ts
import {
  compactRemittance,
  normalizeInvoiceNumber,
  normalizePartyName,
  remittanceHasSimilarInvoiceNumber,
  stripDiacritics,
  uniqueSimilarInvoiceIds,
} from "@/lib/bank-matching/normalize";

describe("stripDiacritics", () => {
  it("removes Hungarian accents", () => {
    expect(stripDiacritics("Árvíztűrő tükörfúrógép")).toBe(
      "Arvizturo tukorfurogep",
    );
  });
});

describe("normalizePartyName", () => {
  it("normalizes accents, case, and company suffixes", () => {
    expect(normalizePartyName("Kovács Éva Kft.")).toBe("kovacs eva");
    expect(normalizePartyName("KOVACS EVA kft")).toBe("kovacs eva");
  });

  it("collapses punctuation and whitespace", () => {
    expect(normalizePartyName("  Acme   —  Bt.  ")).toBe("acme");
  });
});

describe("compactRemittance / invoice number", () => {
  it("extracts comparable invoice tokens", () => {
    expect(normalizeInvoiceNumber("IH-2026/0042")).toBe("IH20260042");
    expect(compactRemittance("Közlemény: IH-2026/0042 köszönöm")).toContain(
      "IH20260042",
    );
  });
});

describe("remittanceHasSimilarInvoiceNumber (typo in the reference, review only)", () => {
  const similar = (remittance: string, number = "INV-2026-0147") =>
    remittanceHasSimilarInvoiceNumber(remittance, number);

  it("finds a swapped pair of digits in the numeric tail", () => {
    expect(similar("INV-2026-0174 fizetes")).toBe(true);
  });

  it("finds one wrong, missing or extra digit in the tail", () => {
    expect(similar("INV-2026-0148")).toBe(true);
    expect(similar("INV-2026-047")).toBe(true);
    expect(similar("INV-2026-01477")).toBe(true);
  });

  it("finds the numeric tail on its own, with or without leading zeros", () => {
    expect(similar("szamla 0147")).toBe(true);
    expect(similar("szamla 147 koszi")).toBe(true);
  });

  it("is false when the exact number is there (that is the exact reason, not this one)", () => {
    expect(similar("INV-2026-0147")).toBe(false);
    expect(similar("inv 2026/0147")).toBe(false);
  });

  it("is false for an unrelated reference or an empty one", () => {
    expect(similar("INV-2026-0299")).toBe(false);
    expect(similar("havi dij")).toBe(false);
    expect(similar("")).toBe(false);
  });

  it("finds a typo in a zero-padded short tail when the padding is kept", () => {
    expect(similar("INV-2026-0041", "INV-2026-0014")).toBe(true);
    expect(similar("szamla 0041", "INV-2026-0014")).toBe(true);
  });

  it("handles a trailing letter after the number and numbers without digits", () => {
    expect(similar("INV-0174-A", "INV-0147-A")).toBe(true);
    expect(similar("ABC", "INV-ABC")).toBe(false);
  });

  it("ignores short tails that would collide with almost anything", () => {
    expect(similar("szamla 15", "INV-2026-0014")).toBe(false);
    expect(similar("8", "INV-7")).toBe(false);
  });

  it("does not treat the year or a long amount as the tail", () => {
    expect(similar("2026 november", "INV-2026-0147")).toBe(false);
    expect(similar("127000 Ft", "INV-2026-0147")).toBe(false);
  });

  it("is not fooled by years, spaced amounts, zero groups, account numbers or postal codes", () => {
    for (const n of ["INV-2026-0202", "INV-2026-0206", "INV-2026-0226"]) {
      expect(similar("2026. november havi dij", n)).toBe(false);
    }
    for (const n of ["INV-2026-0100", "INV-2026-0200", "INV-2026-0300", "INV-2026-0147"]) {
      expect(similar("147 000 Ft", n)).toBe(false);
      expect(similar("147.000 Ft", n)).toBe(false);
    }
    for (const n of ["INV-2026-0100", "INV-2026-0101", "INV-2026-0111"]) {
      expect(similar("HU42 1177 3016 1111 1018 0000 0000", n)).toBe(false);
      expect(similar("11773016-11111018-00000000", n)).toBe(false);
    }
    expect(similar("1147 Budapest", "INV-2026-0147")).toBe(false);
    expect(similar("1147 Budapest", "INV-2026-0114")).toBe(false);
  });

  it("stays fast on a long remittance", () => {
    const long = "szamla 0174 ".repeat(500);
    const t0 = Date.now();
    expect(similar(long)).toBe(true);
    expect(Date.now() - t0).toBeLessThan(200);
  });
});

describe("uniqueSimilarInvoiceIds (set-level: a typo only counts when it is unambiguous)", () => {
  const invs = (...numbers: string[]) => numbers.map((n, i) => ({ id: `i${i}`, invoiceNumber: n }));

  it("returns the one invoice whose number is a near miss", () => {
    expect([...uniqueSimilarInvoiceIds("INV-2026-0174", invs("INV-2026-0147", "INV-2026-0300"))]).toEqual(["i0"]);
  });

  it("returns nothing when two invoices are near misses", () => {
    expect(uniqueSimilarInvoiceIds("INV-2026-0148", invs("INV-2026-0147", "INV-2026-0149")).size).toBe(0);
  });

  it("returns nothing when any invoice is cited exactly", () => {
    expect(uniqueSimilarInvoiceIds("INV-2026-0147", invs("INV-2026-0147", "INV-2026-0148")).size).toBe(0);
  });
});
