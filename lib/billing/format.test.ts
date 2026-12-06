import { formatBillingDate, formatHuf, meterTone } from "@/lib/billing/format";

describe("meterTone", () => {
  it("is blue below 80%, amber from 80%, red at the limit", () => {
    expect(meterTone(11, 15, true)).toBe("blue");
    expect(meterTone(12, 15, true)).toBe("amber");
    expect(meterTone(15, 15, true)).toBe("red");
    expect(meterTone(18, 15, true)).toBe("red");
  });
  it("is always blue when not enforced or unlimited", () => {
    expect(meterTone(18, 15, false)).toBe("blue");
    expect(meterTone(99, null, true)).toBe("blue");
  });
});

describe("formatters", () => {
  it("formats HUF with the unit", () => {
    expect(formatHuf(2990).replace(/\s/g, " ")).toBe("2 990 Ft");
  });
  it("formats a date in Budapest time", () => {
    expect(formatBillingDate("2027-01-04T00:00:00.000Z", "hu")).toContain("2027");
    expect(formatBillingDate("nope", "hu")).toBe("");
  });
});
