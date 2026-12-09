/** @jest-environment node */
import { MIN_QUERY_CHARS, normalizePartnerQuery, isNumericQuery } from "@/lib/partners/query";

describe("normalizePartnerQuery", () => {
  it("trims, collapses whitespace and strips LIKE wildcards", () => {
    expect(normalizePartnerQuery("  Duna   Kft  ")).toBe("Duna Kft");
    expect(normalizePartnerQuery("%%%")).toBe("");
    expect(normalizePartnerQuery("___")).toBe("");
    expect(normalizePartnerQuery("   ")).toBe("");
    expect(normalizePartnerQuery("a%b_c\\d")).toBe("abcd");
  });
  it("truncates to 64 characters", () => {
    expect(normalizePartnerQuery("x".repeat(100))).toHaveLength(64);
  });
  it("requires 3 characters", () => {
    expect(MIN_QUERY_CHARS).toBe(3);
  });
});

describe("isNumericQuery", () => {
  it("is true for digit/dash-only text", () => {
    expect(isNumericQuery("1234")).toBe(true);
    expect(isNumericQuery("12345678-1-23")).toBe(true);
    expect(isNumericQuery("3M Kft")).toBe(false);
  });
});
