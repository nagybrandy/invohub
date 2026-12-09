/** @jest-environment node */
jest.mock("@/db", () => ({ db: {} }));

import { ACTIVATION_FUNNEL, computeFunnel, describeEvent, fillDailySeries } from "@/lib/admin/analytics";

describe("computeFunnel", () => {
  it("counts, per step, the signed-up cohort that reached it", () => {
    const pairs = [
      { userId: "a", name: "signup" },
      { userId: "a", name: "invoice_issued" },
      { userId: "a", name: "nav_submission_ok" },
      { userId: "b", name: "signup" },
      { userId: "b", name: "invoice_issued" },
      { userId: "c", name: "signup" },
      // d did not sign up in the window: not in the cohort
      { userId: "d", name: "invoice_issued" },
    ];
    expect(computeFunnel(pairs, ACTIVATION_FUNNEL)).toEqual([
      { step: "signup", users: 3 },
      { step: "invoice_issued", users: 2 },
      { step: "nav_submission_ok", users: 1 },
      { step: "subscription_started", users: 0 },
    ]);
  });
});

describe("fillDailySeries", () => {
  it("returns one point per day, zero-filled, oldest first", () => {
    const now = new Date("2026-12-09T10:00:00Z");
    const series = fillDailySeries([{ day: "2026-12-08", count: 4 }], 3, now);
    expect(series).toEqual([
      { day: "2026-12-07", count: 0 },
      { day: "2026-12-08", count: 4 },
      { day: "2026-12-09", count: 0 },
    ]);
  });
});

describe("describeEvent", () => {
  it("renders only whitelisted props, as key=value pairs", () => {
    expect(describeEvent({ type: "invoice", lineCount: 2, currencyIsHuf: true })).toBe("type=invoice · lineCount=2 · currencyIsHuf=true");
    expect(describeEvent(null)).toBe("");
  });
});
