import { comparisonRows, grossOf, planPriceLine } from "@/lib/billing/comparison";
import { PLANS, PLAN_IDS } from "@/lib/billing/plans";
import { FEATURE_STATUS } from "@/lib/features/status";

describe("grossOf", () => {
  it("rounds net * 1.27", () => {
    expect(grossOf(2990)).toBe(3797);
    expect(grossOf(59900)).toBe(76073);
    expect(grossOf(0)).toBe(0);
  });
});

describe("yearly price", () => {
  it("is 10 x monthly for every paid plan (the toggle label claims it)", () => {
    for (const id of PLAN_IDS) if (id !== "free") expect(PLANS[id].price.yearly).toBe(PLANS[id].price.monthly * 10);
  });
});

describe("planPriceLine", () => {
  it("returns net, gross and the yearly comparison from PLANS", () => {
    expect(planPriceLine("alap", "monthly")).toEqual({ net: 2990, gross: 3797, interval: "monthly", monthlyEquivalentYearly: null });
    expect(planPriceLine("pro", "yearly")).toEqual({ net: 59900, gross: 76073, interval: "yearly", monthlyEquivalentYearly: 71880 });
    expect(planPriceLine("free", "monthly")).toBeNull();
  });
});

describe("comparisonRows", () => {
  const rows = comparisonRows(PLANS, FEATURE_STATUS);
  it("only the documents row is a per-month count", () => {
    const unitOf = (key: string) => {
      const r = comparisonRows(PLANS, { ...FEATURE_STATUS, webshop: "live" }).find((x) => x.key === key)!;
      return r.kind === "values" ? r.cells.map((c) => (c.kind === "count" ? c.unit : null)) : [];
    };
    expect(unitOf("documents").every((u) => u === "perMonth")).toBe(true);
    for (const key of ["users", "accounts", "webshop"]) expect(unitOf(key).every((u) => u === "none")).toBe(true);
  });
  it("coming-soon rows carry no per-plan cells", () => {
    const soon = comparisonRows(PLANS, { ...FEATURE_STATUS, bankMatching: "comingSoon", aiAssistant: "comingSoon", webshop: "comingSoon" });
    for (const key of ["bankMatching", "aiAssistant", "webshop"]) {
      const row = soon.find((r) => r.key === key)!;
      expect(row.kind).toBe("comingSoon");
      expect(row).not.toHaveProperty("cells");
    }
  });
  it("hidden rows are absent", () => {
    const r = comparisonRows(PLANS, { ...FEATURE_STATUS, bankMatching: "hidden" });
    expect(r.find((x) => x.key === "bankMatching")).toBeUndefined();
  });
  it("a live feature shows per-plan values", () => {
    const r = comparisonRows(PLANS, { ...FEATURE_STATUS, bankMatching: "live" });
    const row = r.find((x) => x.key === "bankMatching")!;
    expect(row.kind).toBe("values");
    expect(row.kind === "values" && row.cells).toHaveLength(4);
  });
  it("document, user and api rows equal PLANS", () => {
    const get = (k: string) => {
      const r = rows.find((x) => x.key === k)!;
      if (r.kind !== "values") throw new Error("expected values");
      return r.cells;
    };
    expect(get("documents")).toEqual(PLAN_IDS.map((id) => ({ kind: "count", value: PLANS[id].limits.documentsPerMonth, unit: "perMonth" })));
    expect(get("users").map((c) => (c as { value: unknown }).value)).toEqual([1, 2, 5, null]);
    expect(get("api").map((c) => (c as { value: unknown }).value)).toEqual([false, false, true, true]);
  });
  it("storno row is the same for every plan", () => {
    const r = rows.find((x) => x.key === "storno")!;
    expect(r.kind === "values" && r.cells.every((c) => c.kind === "always")).toBe(true);
  });
});
