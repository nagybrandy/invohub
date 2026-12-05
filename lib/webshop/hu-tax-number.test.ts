import { isSoleProprietorTaxNumber, parseHuTaxNumber } from "@/lib/webshop/hu-tax-number";

// 13579246: 1*9+3*7+5*3+7*1+9*9+2*7+4*3 = 9+21+15+7+81+14+12 = 159 -> check (10-9)%10 = 1? computed below by the helper;
// the fixtures here are derived from the documented weights 9,7,3,1,9,7,3.
function withCheck(seven: string): string {
  const w = [9, 7, 3, 1, 9, 7, 3];
  const sum = seven.split("").reduce((a, d, i) => a + Number(d) * w[i], 0);
  return seven + String((10 - (sum % 10)) % 10);
}

describe("parseHuTaxNumber", () => {
  const good = withCheck("1357924");
  it("accepts a well-formed number and normalises it", () => {
    expect(parseHuTaxNumber(`${good}243`)).toEqual({ ok: true, normalized: `${good}-2-43` });
    expect(parseHuTaxNumber(`${good}-2-43`)).toEqual({ ok: true, normalized: `${good}-2-43` });
  });
  it("rejects wrong length, letters and bad checksum", () => {
    expect(parseHuTaxNumber("1234")).toEqual({ ok: false });
    expect(parseHuTaxNumber("abcdefgh-1-23")).toEqual({ ok: false });
    const bad = good.slice(0, 7) + String((Number(good[7]) + 1) % 10);
    expect(parseHuTaxNumber(`${bad}-2-43`)).toEqual({ ok: false });
  });
  it("flags 8xxxxxxx numbers (derived from a private-person tax id) as sole proprietors", () => {
    expect(isSoleProprietorTaxNumber(`${withCheck("8357924")}-1-23`)).toBe(true);
    expect(isSoleProprietorTaxNumber(`${good}-2-43`)).toBe(false);
  });
});
