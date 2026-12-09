import {
  cadenceLabel,
  daysUntil,
  errorKeyFor,
  missedLimit,
  monthEndHintApplies,
  nextRunLabel,
} from "@/lib/recurring/format";
import type { RecurringTemplate } from "@/lib/recurring/client-types";

const t = (key: string, params?: Record<string, unknown>) => (params ? `${key}:${JSON.stringify(params)}` : key);
const tpl = (over: Partial<RecurringTemplate> = {}) =>
  ({
    frequency: "monthly",
    startDate: "2026-12-31",
    endDate: null,
    maxOccurrences: null,
    occurrencesCreated: 0,
    nextRunDate: "2026-12-31",
    status: "active",
    ...over,
  }) as RecurringTemplate;

describe("daysUntil / nextRunLabel", () => {
  it("counts calendar days", () => {
    expect(daysUntil("2026-12-31", "2026-12-06")).toBe(25);
    expect(daysUntil("2026-12-06", "2026-12-06")).toBe(0);
  });
  it("labels today, tomorrow and n days", () => {
    expect(nextRunLabel("2026-12-06", "2026-12-06", t)).toBe("recurring.today");
    expect(nextRunLabel("2026-12-07", "2026-12-06", t)).toBe("recurring.tomorrow");
    expect(nextRunLabel("2026-12-31", "2026-12-06", t)).toBe('recurring.inDays:{"count":25}');
  });
});

describe("cadenceLabel", () => {
  it("monthly and quarterly name the start day, no end / date / count", () => {
    expect(cadenceLabel(tpl(), t, "hu")).toBe('recurring.cadence.monthly:{"day":31} · recurring.endLine.none');
    expect(cadenceLabel(tpl({ frequency: "quarterly", endDate: "2027-10-01", startDate: "2027-01-01" }), t, "hu")).toContain(
      'recurring.cadence.quarterly:{"day":1} · recurring.endLine.date'
    );
    expect(cadenceLabel(tpl({ maxOccurrences: 12 }), t, "hu")).toContain('recurring.endLine.count:{"count":12}');
  });
  it("yearly names the month and day", () => {
    expect(cadenceLabel(tpl({ frequency: "yearly", startDate: "2027-03-15" }), t, "en")).toMatch(/recurring\.cadence\.yearly:\{"date":"March 15"\}/);
  });
});

describe("monthEndHintApplies", () => {
  it("is true only for start days 29-31", () => {
    expect(monthEndHintApplies("2027-01-28")).toBe(false);
    expect(monthEndHintApplies("2027-01-29")).toBe(true);
    expect(monthEndHintApplies("2027-01-31")).toBe(true);
    expect(monthEndHintApplies("")).toBe(false);
  });
});

describe("errorKeyFor", () => {
  it("maps API codes to recurring.errors.* keys", () => {
    expect(errorKeyFor("startInPast")).toBe("recurring.errors.startInPast");
    expect(errorKeyFor("endBeforeStart")).toBe("recurring.errors.endBeforeStart");
    expect(errorKeyFor("endAndCount")).toBe("recurring.errors.endAndCount");
    expect(errorKeyFor("sourceNotAllowed")).toBe("recurring.errors.sourceNotAllowed");
    expect(errorKeyFor("missed_exceeds_remaining")).toBe("recurring.errors.missedExceedsRemaining");
    expect(errorKeyFor("not_missed")).toBe("recurring.errors.notMissed");
    expect(errorKeyFor("partner_missing")).toBe("recurring.errors.partnerMissing");
    expect(errorKeyFor("whatever")).toBe("recurring.errors.generic");
    expect(errorKeyFor(undefined)).toBe("recurring.errors.generic");
  });
});

describe("missedLimit", () => {
  it("is null without a count rule", () => {
    expect(missedLimit(tpl())).toBeNull();
  });
  it("is max - created, never below 0", () => {
    expect(missedLimit(tpl({ maxOccurrences: 3, occurrencesCreated: 1 }))).toEqual({ remaining: 2, created: 1, max: 3 });
    expect(missedLimit(tpl({ maxOccurrences: 3, occurrencesCreated: 5 }))).toEqual({ remaining: 0, created: 5, max: 3 });
  });
});
