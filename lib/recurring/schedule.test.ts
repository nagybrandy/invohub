import {
  defaultStartDate,
  dueOccurrences,
  nextOccurrenceOnOrAfter,
  nextRunAfter,
  occurrenceDate,
  previewRuns,
} from "@/lib/recurring/schedule";

const seq = (start: string, f: "monthly" | "quarterly" | "yearly", count: number) =>
  Array.from({ length: count }, (_, n) => occurrenceDate(start, f, n));

describe("occurrenceDate", () => {
  it("anchors on the start day: Jan 31 monthly does not drift to the 28th", () => {
    expect(seq("2027-01-31", "monthly", 5)).toEqual([
      "2027-01-31", "2027-02-28", "2027-03-31", "2027-04-30", "2027-05-31",
    ]);
  });
  it("handles leap years", () => {
    expect(occurrenceDate("2028-01-31", "monthly", 1)).toBe("2028-02-29");
    expect(seq("2028-02-29", "yearly", 5)).toEqual([
      "2028-02-29", "2029-02-28", "2030-02-28", "2031-02-28", "2032-02-29",
    ]);
  });
  it("quarterly and yearly use steps of 3 and 12 months", () => {
    expect(seq("2026-11-30", "quarterly", 3)).toEqual(["2026-11-30", "2027-02-28", "2027-05-30"]);
    expect(seq("2026-12-06", "yearly", 2)).toEqual(["2026-12-06", "2027-12-06"]);
  });
  it("rolls the year over", () => {
    expect(occurrenceDate("2026-12-15", "monthly", 1)).toBe("2027-01-15");
  });
});

describe("nextOccurrenceOnOrAfter", () => {
  it("returns the start itself when it is on or after the day", () => {
    expect(nextOccurrenceOnOrAfter("2027-01-31", "monthly", "2027-01-10")).toEqual({ n: 0, date: "2027-01-31" });
  });
  it("finds the first occurrence on or after a later day", () => {
    expect(nextOccurrenceOnOrAfter("2027-01-31", "monthly", "2027-02-28")).toEqual({ n: 1, date: "2027-02-28" });
    expect(nextOccurrenceOnOrAfter("2027-01-31", "monthly", "2027-03-01")).toEqual({ n: 2, date: "2027-03-31" });
    expect(nextOccurrenceOnOrAfter("2026-11-30", "quarterly", "2027-03-01").date).toBe("2027-05-30");
  });
});

describe("nextRunAfter (create / edit / resume rule)", () => {
  const base = { frequency: "monthly" as const, startDate: "2027-01-15", endDate: null, maxOccurrences: null, occurrencesCreated: 0 };

  it("is the first occurrence on or after today when nothing ran yet", () => {
    expect(nextRunAfter(base, null, "2027-01-20")).toBe("2027-02-15");
    expect(nextRunAfter(base, null, "2027-01-15")).toBe("2027-01-15");
  });
  it("never goes back to or before the latest handled period", () => {
    expect(nextRunAfter({ ...base, startDate: "2027-01-01" }, "2027-02-01", "2027-01-05")).toBe("2027-03-01");
  });
  it("edit case: draft created for 01-01, start edited to 01-15 - no second January draft", () => {
    expect(nextRunAfter(base, "2027-01-01", "2027-01-01")).toBe("2027-02-15");
  });
  it("quarterly: same calendar quarter as the latest period is skipped", () => {
    const q = { ...base, frequency: "quarterly" as const, startDate: "2027-02-20" };
    expect(nextRunAfter(q, "2027-01-10", "2027-01-10")).toBe("2027-05-20");
  });
  it("yearly: same calendar year is skipped", () => {
    const y = { ...base, frequency: "yearly" as const, startDate: "2027-06-01" };
    expect(nextRunAfter(y, "2027-01-01", "2027-01-02")).toBe("2028-06-01");
  });
  it("end date is inclusive; the first occurrence after it finishes the template", () => {
    const e = { ...base, endDate: "2027-03-15" };
    expect(nextRunAfter(e, "2027-02-15", "2027-02-16")).toBe("2027-03-15");
    expect(nextRunAfter(e, "2027-03-15", "2027-03-16")).toBeNull();
  });
  it("count counts created drafts, not calendar periods", () => {
    const c = { ...base, maxOccurrences: 2, occurrencesCreated: 1 };
    expect(nextRunAfter(c, "2027-01-15", "2027-05-01")).toBe("2027-05-15");
    expect(nextRunAfter({ ...c, occurrencesCreated: 2 }, "2027-05-15", "2027-05-16")).toBeNull();
  });
});

describe("dueOccurrences", () => {
  const t = { frequency: "monthly" as const, startDate: "2027-01-15", endDate: null, maxOccurrences: null, occurrencesCreated: 0, nextRunDate: "2027-01-15" };
  it("one-day lateness yields exactly the one period", () => {
    expect(dueOccurrences(t, "2027-01-16")).toEqual(["2027-01-15"]);
  });
  it("a 3-period gap returns 3 dates, the last is the one to create", () => {
    expect(dueOccurrences(t, "2027-03-20")).toEqual(["2027-01-15", "2027-02-15", "2027-03-15"]);
  });
  it("nothing is due before the next run date", () => {
    expect(dueOccurrences(t, "2027-01-14")).toEqual([]);
  });
  it("respects the end date", () => {
    expect(dueOccurrences({ ...t, endDate: "2027-02-15" }, "2027-06-01")).toEqual(["2027-01-15", "2027-02-15"]);
  });
});

describe("previewRuns / defaultStartDate", () => {
  it("previews the next 3 dates", () => {
    expect(previewRuns({ frequency: "monthly", startDate: "2027-01-31", endDate: null, maxOccurrences: null }, "2027-01-01")).toEqual([
      "2027-01-31", "2027-02-28", "2027-03-31",
    ]);
  });
  it("honours the remaining count and end date", () => {
    expect(previewRuns({ frequency: "monthly", startDate: "2027-01-15", endDate: null, maxOccurrences: 2 }, "2027-01-01")).toEqual(["2027-01-15", "2027-02-15"]);
    expect(previewRuns({ frequency: "monthly", startDate: "2027-01-15", endDate: "2027-02-20", maxOccurrences: null }, "2027-01-01")).toEqual(["2027-01-15", "2027-02-15"]);
  });
  it("default start: source issue date plus one interval", () => {
    expect(defaultStartDate("2027-01-10", "monthly", "2027-01-12")).toBe("2027-02-10");
  });
  it("default start is clamped to the first occurrence on or after today", () => {
    expect(defaultStartDate("2025-01-10", "monthly", "2027-01-12")).toBe("2027-02-10");
    expect(defaultStartDate("2025-01-31", "monthly", "2027-03-01")).toBe("2027-03-31");
  });
});
