import { parseCsv } from "@/lib/bank-import/csv/reader";
import { detectBankFormat, parseBankCsv, BANK_MAPPINGS } from "@/lib/bank-import/csv";
import { REVOLUT_CSV, WISE_CSV, OTP_LIKE_CSV, OTP_DIREKT_CSV, KH_CSV } from "@/lib/bank-import/__fixtures__/csv";

describe("parseCsv", () => {
  it("handles BOM, quotes, escaped quotes, embedded newlines and CRLF", () => {
    const rows = parseCsv('﻿a;b\r\n"x;1";"he said ""hi"""\r\n"l1\nl2";z\r\n');
    expect(rows).toEqual([["a", "b"], ["x;1", 'he said "hi"'], ["l1\nl2", "z"]]);
  });
  it("auto-detects comma and semicolon delimiters", () => {
    expect(parseCsv("a,b\n1,2")[1]).toEqual(["1", "2"]);
    expect(parseCsv("a;b\n1;2")[1]).toEqual(["1", "2"]);
  });
  it("ignores delimiters inside quotes when detecting", () => {
    expect(parseCsv('"a,b,c";d\n1;2')[0]).toEqual(["a,b,c", "d"]);
  });
  it("drops blank lines", () => {
    expect(parseCsv("a,b\n\n1,2\n")).toHaveLength(2);
  });
});

describe("detectBankFormat", () => {
  it("detects Revolut and Wise from their documented headers", () => {
    expect(detectBankFormat(parseCsv(REVOLUT_CSV)[0])).toBe("revolut");
    expect(detectBankFormat(parseCsv(WISE_CSV)[0])).toBe("wise");
  });
  it("returns null for unknown or unverified formats", () => {
    expect(detectBankFormat(["Foo", "Bar"])).toBeNull();
    expect(detectBankFormat(parseCsv(OTP_LIKE_CSV)[0])).toBeNull();
  });
  it("covers every requested bank, with unverified ones flagged", () => {
    expect(Object.keys(BANK_MAPPINGS).sort()).toEqual(
      ["cib", "erste", "kh", "mbh", "otp", "raiffeisen", "revolut", "unicredit", "wise"]
    );
    expect(BANK_MAPPINGS.revolut.verified).toBe(true);
    expect(BANK_MAPPINGS.otp.verified).toBe(false);
  });
});

describe("parseBankCsv", () => {
  it("parses Revolut, skipping non-completed rows", () => {
    const r = parseBankCsv(REVOLUT_CSV);
    expect(r.bank).toBe("revolut");
    expect(r.transactions).toHaveLength(2);
    expect(r.transactions[0]).toMatchObject({
      bookingDate: "2026-11-02",
      amount: "-12.50",
      currency: "EUR",
      remittanceUnstructured: "Coffee, beans",
    });
    expect(r.transactions[1].amount).toBe("1000.00");
  });

  it("parses Wise with payer/payee names and TransferWise ID as ref", () => {
    const r = parseBankCsv(WISE_CSV);
    expect(r.bank).toBe("wise");
    expect(r.transactions[0]).toMatchObject({
      bookingDate: "2026-11-05",
      amount: "250.00",
      currency: "EUR",
      counterpartyName: "Alice Payer",
      bankRef: "TRANSFER-111",
      remittanceUnstructured: "INV-2026-0007",
    });
    expect(r.transactions[1]).toMatchObject({
      amount: "-40.10",
      counterpartyName: "Bob Payee",
      counterpartyAccount: "DE89370400440532013000",
    });
  });

  it("parses an explicitly chosen Hungarian bank mapping with decimal commas", () => {
    const r = parseBankCsv(OTP_LIKE_CSV, "otp");
    expect(r.transactions[0]).toMatchObject({
      bookingDate: "2026-11-03",
      valueDate: "2026-11-04",
      amount: "-1234567.50",
      currency: "HUF",
      counterpartyAccount: "117730161111101800000000",
    });
    expect(r.transactions[1].amount).toBe("98000");
  });

  it("reports rows it cannot parse instead of throwing", () => {
    const r = parseBankCsv(
      "Könyvelés dátuma;Összeg;Devizanem\nrossz;1,0;HUF\n2026-11-03;x;HUF",
      "otp"
    );
    expect(r.transactions).toHaveLength(0);
    expect(r.skipped).toHaveLength(2);
  });

  it("throws when no format is detected and none is given", () => {
    expect(() => parseBankCsv("Foo;Bar\n1;2")).toThrow(/format/i);
  });
});

describe("Hungarian bank exports (documented formats, still unverified)", () => {
  it("parses OTP's headerless semicolon export by column position", () => {
    const r = parseBankCsv(OTP_DIREKT_CSV, "otp");
    expect(r.verified).toBe(false);
    expect(r.skipped).toEqual([]);
    expect(r.transactions).toHaveLength(2);
    expect(r.transactions[0]).toMatchObject({
      bookingDate: "2026-11-03",
      valueDate: "2026-11-03",
      amount: "150000",
      currency: "HUF",
      counterpartyName: "Minta Kft.",
      counterpartyAccount: "123456781234567812345678",
      remittanceUnstructured: "INV-2026-0042",
    });
    expect(r.transactions[1]).toMatchObject({ amount: "-2490", counterpartyName: "Példa Szolgáltató Zrt." });
  });

  it("still reads an OTP file that does have a header row", () => {
    expect(parseBankCsv(OTP_LIKE_CSV, "otp").transactions).toHaveLength(2);
  });

  it("parses K&H's tab-separated export with its own header names", () => {
    const r = parseBankCsv(KH_CSV, "kh");
    expect(r.verified).toBe(false);
    expect(r.skipped).toEqual([]);
    expect(r.transactions[0]).toMatchObject({
      bookingDate: "2026-11-03",
      amount: "150000",
      currency: "HUF",
      counterpartyName: "Minta Kft.",
      remittanceUnstructured: "INV-2026-0043",
    });
    expect(r.transactions[1].amount).toBe("-2490");
  });

  it("never auto-detects the unverified Hungarian formats", () => {
    expect(detectBankFormat(parseCsv(KH_CSV)[0])).toBeNull();
    expect(detectBankFormat(parseCsv(OTP_DIREKT_CSV)[0])).toBeNull();
  });
});
