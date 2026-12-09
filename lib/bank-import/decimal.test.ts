import { normalizeDecimal } from "@/lib/bank-import/decimal";

describe("normalizeDecimal", () => {
  it.each([
    ["1234.50", "1234.50"],
    ["-1234,50", "-1234.50"],
    ["1 234,50", "1234.50"],
    ["1 234,5", "1234.5"],
    ["1.234,50", "1234.50"],
    ["1,234.50", "1234.50"],
    ["1.234.567", "1234567"],
    ["1,234,567", "1234567"],
    ["+500", "500"],
    ["(12,00)", "-12.00"],
    ["0012.5", "12.5"],
    ["-0,5", "-0.5"],
    ["12 345 Ft", "12345"],
  ])("%s -> %s", (input, expected) => {
    expect(normalizeDecimal(input)).toBe(expected);
  });

  it("honours an explicit decimal separator", () => {
    expect(normalizeDecimal("1.234", { decimalSeparator: "," })).toBe("1234");
    expect(normalizeDecimal("1,234", { decimalSeparator: "." })).toBe("1234");
  });

  it("returns null for junk and empty input", () => {
    expect(normalizeDecimal("")).toBeNull();
    expect(normalizeDecimal("abc")).toBeNull();
    expect(normalizeDecimal("1,2,3,x")).toBeNull();
  });
});
