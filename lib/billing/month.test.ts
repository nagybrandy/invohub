import { budapestMonthRange } from "@/lib/billing/month";

describe("budapestMonthRange", () => {
  it("uses the Europe/Budapest calendar month (winter, UTC+1)", () => {
    const { start, end } = budapestMonthRange(new Date("2026-12-10T10:00:00Z"));
    expect(start.toISOString()).toBe("2026-11-30T23:00:00.000Z");
    expect(end.toISOString()).toBe("2026-12-31T23:00:00.000Z");
  });

  it("handles summer time (UTC+2)", () => {
    const { start, end } = budapestMonthRange(new Date("2026-07-15T10:00:00Z"));
    expect(start.toISOString()).toBe("2026-06-30T22:00:00.000Z");
    expect(end.toISOString()).toBe("2026-07-31T22:00:00.000Z");
  });

  it("an instant just after Budapest midnight on the 1st belongs to the NEW month although it is still the last UTC day", () => {
    const { start } = budapestMonthRange(new Date("2026-12-31T23:30:00Z")); // 00:30 on 1 Jan in Budapest
    expect(start.toISOString()).toBe("2026-12-31T23:00:00.000Z");
  });

  it("crosses the DST change inside the month correctly (March)", () => {
    const { start, end } = budapestMonthRange(new Date("2026-03-15T12:00:00Z"));
    expect(start.toISOString()).toBe("2026-02-28T23:00:00.000Z");
    expect(end.toISOString()).toBe("2026-03-31T22:00:00.000Z");
  });
});
