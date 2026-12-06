import {
  OSS_RATES,
  OSS_DISTANCE_SALES_THRESHOLD_EUR,
  checkOssEligibility,
  ossThresholdWarning,
} from "@/lib/invoices/oss-rates";

describe("OSS_RATES data", () => {
  it("covers all 27 EU member states exactly once", () => {
    const codes = OSS_RATES.map((r) => r.country);
    expect(codes).toHaveLength(27);
    expect(new Set(codes).size).toBe(27);
    expect(codes).toContain("HU");
    expect(codes).toContain("EL");
  });

  it("gives every entry a source URL, an ISO effective date and verified:false", () => {
    for (const r of OSS_RATES) {
      expect(r.sourceUrl).toMatch(/^https:\/\//);
      expect(r.effectiveFrom).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(r.checkedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(r.verified).toBe(false);
      expect(r.standard).toBeGreaterThan(0);
      expect(Array.isArray(r.reduced)).toBe(true);
    }
  });

  it("matches spot values from the research table", () => {
    const by = Object.fromEntries(OSS_RATES.map((r) => [r.country, r]));
    expect(by.DE.standard).toBe(19);
    expect(by.DE.reduced).toEqual([7]);
    expect(by.FI.standard).toBe(25.5);
    expect(by.HU.standard).toBe(27);
    expect(by.HU.reduced).toEqual([5, 18]);
    expect(by.FR.superReduced).toBe(2.1);
    expect(by.EL.reduced).toEqual([6, 13]);
  });
});

describe("checkOssEligibility", () => {
  it("blocks OSS for AAM (alanyi adómentes) users", () => {
    expect(checkOssEligibility({ isAam: true })).toEqual({ eligible: false, reason: "aam" });
  });
  it("allows it otherwise", () => {
    expect(checkOssEligibility({ isAam: false })).toEqual({ eligible: true });
  });
});

describe("ossThresholdWarning", () => {
  it("has the 10 000 EUR limit", () => {
    expect(OSS_DISTANCE_SALES_THRESHOLD_EUR).toBe(10000);
  });
  it("is null when both years are within the limit (exactly 10 000 is not exceeded)", () => {
    expect(ossThresholdWarning({ currentYearNetEur: 10000, previousYearNetEur: 9999 })).toBeNull();
  });
  it("warns when the current year exceeds it", () => {
    const w = ossThresholdWarning({ currentYearNetEur: 10000.01, previousYearNetEur: 0 });
    expect(w).toEqual({ exceededIn: ["current"], requiresChangeNotification: true });
  });
  it("warns when only the preceding year exceeded it", () => {
    const w = ossThresholdWarning({ currentYearNetEur: 0, previousYearNetEur: 12000 });
    expect(w).toEqual({ exceededIn: ["previous"], requiresChangeNotification: true });
  });
  it("reports both years", () => {
    const w = ossThresholdWarning({ currentYearNetEur: 11000, previousYearNetEur: 12000 });
    expect(w?.exceededIn).toEqual(["current", "previous"]);
  });
});
