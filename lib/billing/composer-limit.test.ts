import { composerLimit, isPlanLimitError } from "@/lib/billing/composer-limit";
import { ApiError } from "@/lib/api/client";
import type { BillingStatus } from "@/lib/billing/view";

const status = (over: Partial<BillingStatus> = {}, used = 12, limit: number | null = 15): BillingStatus =>
  ({
    configured: true,
    purchasable: {} as BillingStatus["purchasable"],
    enforcement: true,
    canManage: true,
    hasCustomer: false,
    state: "free",
    plan: "free",
    subscribedPlan: null,
    interval: null,
    currentPeriodEnd: null,
    graceEndsAt: null,
    grandfatherEndsAt: null,
    usage: { documents: { used, limit } },
    periodResetsAt: "2027-01-01T00:00:00.000Z",
    limitReached: limit !== null && used >= limit,
    ...over,
  }) as BillingStatus;

describe("composerLimit", () => {
  it("shows nothing without a status or with enforcement off", () => {
    expect(composerLimit(null, "invoice")).toMatchObject({ chip: null, blocked: false });
    expect(composerLimit(status({ enforcement: false }, 99), "invoice")).toMatchObject({ chip: null, blocked: false });
  });
  it("shows nothing for unlimited plans", () => {
    expect(composerLimit(status({}, 50, null), "invoice")).toMatchObject({ chip: null, blocked: false });
  });
  it("hides the chip below 80%, amber from 80%, red at the limit", () => {
    expect(composerLimit(status({}, 11), "invoice").chip).toBeNull();
    expect(composerLimit(status({}, 12), "invoice").chip).toMatchObject({ tone: "amber", used: 12, limit: 15 });
    expect(composerLimit(status({}, 15), "invoice").chip).toMatchObject({ tone: "red" });
  });
  it("blocks issuing at the limit but only for non-exempt types", () => {
    expect(composerLimit(status({}, 15), "invoice").blocked).toBe(true);
    expect(composerLimit(status({}, 15), "proforma").blocked).toBe(true);
    expect(composerLimit(status({}, 15), "receipt").blocked).toBe(true);
  });
  it("NEVER blocks storno or helyesbítő, even over the limit", () => {
    for (const type of ["storno", "modify"]) {
      const r = composerLimit(status({}, 99), type);
      expect(r.blocked).toBe(false);
    }
  });
  it("tells read-only roles who can change the plan (no upgrade button)", () => {
    expect(composerLimit(status({ canManage: false }, 15), "invoice")).toMatchObject({ blocked: true, canUpgrade: false });
    expect(composerLimit(status({ canManage: true }, 15), "invoice")).toMatchObject({ canUpgrade: true });
  });
});

describe("isPlanLimitError", () => {
  it("recognises the 402 planLimitReached response and its limit", () => {
    expect(isPlanLimitError(new ApiError("x", 402, "planLimitReached", { limit: 15 }))).toEqual({ limit: 15 });
    expect(isPlanLimitError(new ApiError("x", 402, "planLimitReached"))).toEqual({ limit: null });
  });
  it("ignores other errors", () => {
    expect(isPlanLimitError(new ApiError("x", 409, "alreadyConverted"))).toBeNull();
    expect(isPlanLimitError(new ApiError("x", 402, "somethingElse"))).toBeNull();
    expect(isPlanLimitError(new Error("x"))).toBeNull();
  });
});
