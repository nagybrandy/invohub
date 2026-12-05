// Calendar-day arithmetic must not depend on the machine's time zone: the
// composer's issue / due dates are plain YYYY-MM-DD values.
process.env.TZ = "Europe/Budapest";

import { addDaysIso, todayBudapestIso } from "@/lib/dates/iso-day";

describe("addDaysIso", () => {
  it("adds calendar days (2026-12-05 + 8 = 2026-12-13, + 0 = same day)", () => {
    expect(addDaysIso("2026-12-05", 8)).toBe("2026-12-13");
    expect(addDaysIso("2026-12-05", 0)).toBe("2026-12-05");
  });
  it("crosses month, year and DST boundaries", () => {
    expect(addDaysIso("2026-12-28", 8)).toBe("2027-01-05");
    expect(addDaysIso("2026-03-25", 8)).toBe("2026-04-02"); // spring DST switch on 03-29
    expect(addDaysIso("2026-10-20", 10)).toBe("2026-10-30");
    expect(addDaysIso("2026-03-01", -1)).toBe("2026-02-28");
  });
});

describe("todayBudapestIso", () => {
  afterEach(() => jest.useRealTimers());
  it("is the Budapest calendar date shortly after local midnight", () => {
    jest.useFakeTimers().setSystemTime(new Date("2026-12-04T23:30:00Z")); // 00:30 on 12-05 in Budapest (CET)
    expect(todayBudapestIso()).toBe("2026-12-05");
  });
  it("uses Budapest, not UTC, in summer time too", () => {
    jest.useFakeTimers().setSystemTime(new Date("2026-07-14T22:30:00Z")); // 00:30 on 07-15 (CEST)
    expect(todayBudapestIso()).toBe("2026-07-15");
  });
});
