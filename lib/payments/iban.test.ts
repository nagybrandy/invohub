import { huAccountToIban, IbanError, isValidIban, normalizeIban, toIbanFromAnyAccount } from "./iban";

const HU_IBAN = "HU42117730161111101800000000";

describe("normalizeIban", () => {
  it("strips spaces and upper-cases", () => {
    expect(normalizeIban(" hu42 1177 3016 1111 1018 0000 0000 ")).toBe(HU_IBAN);
  });
});

describe("isValidIban", () => {
  it("accepts well-known valid IBANs", () => {
    expect(isValidIban(HU_IBAN)).toBe(true);
    expect(isValidIban("DE89 3704 0044 0532 0130 00")).toBe(true);
    expect(isValidIban("GB82WEST12345698765432")).toBe(true);
  });
  it("rejects a bad checksum, bad length and junk", () => {
    expect(isValidIban("HU43117730161111101800000000")).toBe(false);
    expect(isValidIban("HU4211773016111110180000000")).toBe(false);
    expect(isValidIban("")).toBe(false);
    expect(isValidIban("1234")).toBe(false);
    expect(isValidIban("HU42-1177!")).toBe(false);
  });
  it("enforces the exact HU length of 28", () => {
    expect(isValidIban("HU421177301611111018000000000")).toBe(false);
  });
});

describe("huAccountToIban", () => {
  it("converts a 24-digit account (with dashes or spaces)", () => {
    expect(huAccountToIban("11773016-11111018-00000000")).toBe(HU_IBAN);
    expect(huAccountToIban("11773016 11111018 00000000")).toBe(HU_IBAN);
    expect(huAccountToIban("117730161111101800000000")).toBe(HU_IBAN);
  });
  it("pads a 16-digit account with eight zeros", () => {
    expect(huAccountToIban("11773016-11111018")).toBe(HU_IBAN);
  });
  it("throws a typed error for other shapes", () => {
    expect(() => huAccountToIban("1234")).toThrow(IbanError);
    expect(() => huAccountToIban("1177301611111018ab000000")).toThrow(IbanError);
  });
});

describe("HU 9-7-3-1 check digits", () => {
  it("rejects single-digit typos in either block", () => {
    expect(() => huAccountToIban("11773017-11111018")).toThrow(IbanError);
    expect(() => huAccountToIban("11773016-11111019")).toThrow(IbanError);
    expect(() => huAccountToIban("11773016-11111018-00000001")).toThrow(IbanError);
  });
  it("rejects an IBAN whose mod-97 is right but BBAN check digit is wrong", () => {
    const bban = "117730171111101800000000";
    const check = 98 - Number(BigInt(`${bban}173000`) % BigInt(97));
    expect(isValidIban(`HU${String(check).padStart(2, "0")}${bban}`)).toBe(false);
  });
});

describe("toIbanFromAnyAccount", () => {
  it("passes a valid IBAN through normalised", () => {
    expect(toIbanFromAnyAccount("de89 3704 0044 0532 0130 00")).toBe("DE89370400440532013000");
  });
  it("converts HU BBAN", () => {
    expect(toIbanFromAnyAccount("11773016-11111018")).toBe(HU_IBAN);
  });
  it("rejects an IBAN with a bad checksum", () => {
    expect(() => toIbanFromAnyAccount("HU43117730161111101800000000")).toThrow(IbanError);
  });
});
