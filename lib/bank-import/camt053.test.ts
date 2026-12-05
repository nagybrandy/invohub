import { parseCamt053 } from "@/lib/bank-import/camt053";
import { CAMT_001_02, CAMT_001_08 } from "@/lib/bank-import/__fixtures__/camt";

describe("parseCamt053 (001.02)", () => {
  const result = parseCamt053(CAMT_001_02);

  it("detects the version", () => {
    expect(result.version).toBe("001.02");
  });

  it("parses a credit with structured reference", () => {
    expect(result.transactions[0]).toEqual({
      bookingDate: "2026-11-03",
      valueDate: "2026-11-03",
      amount: "125000.00",
      currency: "HUF",
      counterpartyName: "Minta Kft. & Társa",
      counterpartyAccount: "HU42117730161111101800000000",
      remittanceUnstructured: "INV-2026-0042 kifizetes",
      remittanceStructured: "RF18539007547034",
      bankRef: "BANKREF-1",
      endToEndId: "E2E-1",
      ownAccount: null,
      reversal: false,
    });
  });

  it("signs debits negative and uses the creditor as counterparty", () => {
    const debit = result.transactions[1];
    expect(debit.amount).toBe("-9990.50");
    expect(debit.counterpartyName).toBe("Szolgáltató Zrt.");
    expect(debit.counterpartyAccount).toBe("117730161111111800000000");
    expect(debit.endToEndId).toBeNull();
    expect(debit.bankRef).toBeNull();
  });

  it("skips pending entries", () => {
    expect(result.transactions).toHaveLength(2);
  });
});

describe("parseCamt053 (001.08)", () => {
  const result = parseCamt053(CAMT_001_08);

  it("detects the version and nested Pty names", () => {
    expect(result.version).toBe("001.08");
    expect(result.transactions[0].counterpartyName).toBe("Example Ltd");
    expect(result.transactions[0].counterpartyAccount).toBe("DE89370400440532013000");
  });

  it("splits multiple TxDtls with their own amounts and distinct refs", () => {
    expect(result.transactions.map((t) => t.amount)).toEqual(["100.10", "50.00", "-20.00", "5.00"]);
    expect(result.transactions[0].bankRef).toBe("ACC-SVCR-1");
    // NtryRef is never a global reference; no AcctSvcrRef -> no bankRef.
    expect(result.transactions[1].bankRef).toBeNull();
    expect(result.transactions[2].bankRef).toBeNull();
  });

  it("keeps the sign on reversals and ignores NOTPROVIDED end-to-end ids", () => {
    expect(result.transactions[3].amount).toBe("5.00");
    expect(result.transactions[3].bankRef).toBeNull();
    expect(result.transactions[0].endToEndId).toBeNull();
  });
});

describe("parseCamt053 errors", () => {
  it("rejects non camt.053 documents", () => {
    expect(() =>
      parseCamt053("<Document xmlns='urn:iso:std:iso:20022:tech:xsd:pain.001.001.03'/>")
    ).toThrow(/camt\.053/);
  });
  it("rejects malformed xml", () => {
    expect(() => parseCamt053("<a><b></a>")).toThrow();
  });
});
