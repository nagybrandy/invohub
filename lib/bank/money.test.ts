import { fromMinor, numberToMinor, toMinor } from "@/lib/bank/money";

describe("bank money", () => {
  it.each([
    ["1234.50", 123450],
    ["-1234.5", -123450],
    ["0", 0],
    ["12.000", 1200],
    ["12", 1200],
    ["0.07", 7],
  ])("toMinor(%s)", (s, n) => expect(toMinor(s)).toBe(n));

  it.each(["", "abc", "1.234", "1,5", "--1", "1e3"])("toMinor rejects %s", (s) =>
    expect(toMinor(s)).toBeNull()
  );

  it("fromMinor round trips", () => {
    expect(fromMinor(123450)).toBe("1234.50");
    expect(fromMinor(-7)).toBe("-0.07");
    expect(toMinor(fromMinor(-99999905))).toBe(-99999905);
  });

  it("numberToMinor rounds float noise", () => {
    expect(numberToMinor(0.1 + 0.2)).toBe(30);
    expect(numberToMinor(127000)).toBe(12700000);
  });
});
