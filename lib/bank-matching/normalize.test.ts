// lib/bank-matching/normalize.test.ts
import {
  compactRemittance,
  normalizeInvoiceNumber,
  normalizePartyName,
  remittanceHasSimilarInvoiceNumber,
  stripDiacritics,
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

  it("ignores short tails that would collide with almost anything", () => {
    expect(similar("szamla 15", "INV-2026-0014")).toBe(false);
    expect(similar("8", "INV-7")).toBe(false);
  });

  it("does not treat the year or a long amount as the tail", () => {
    expect(similar("2026 november", "INV-2026-0147")).toBe(false);
    expect(similar("127000 Ft", "INV-2026-0147")).toBe(false);
  });
});
