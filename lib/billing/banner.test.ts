import { pickBanner } from "@/lib/billing/banner";
import type { BillingStatus } from "@/lib/billing/view";

const base: BillingStatus = {
  configured: true,
  purchasable: { alap: { monthly: true, yearly: true }, pro: { monthly: true, yearly: true }, uzlet: { monthly: true, yearly: true } },
  enforcement: true,
  canManage: true,
  hasCustomer: true,
  state: "free",
  plan: "free",
  subscribedPlan: null,
  interval: null,
  currentPeriodEnd: null,
  graceEndsAt: null,
  grandfatherEndsAt: null,
  usage: { documents: { used: 3, limit: 15 } },
  periodResetsAt: "2027-01-01T00:00:00.000Z",
  limitReached: false,
};
const pick = (over: Partial<BillingStatus> = {}, ctx: Partial<Parameters<typeof pickBanner>[1]> = {}) =>
  pickBanner({ ...base, ...over }, { loadError: false, checkoutError: false, returnFlag: null, processing: false, native: false, ...ctx });

describe("pickBanner", () => {
  it("is null in a calm paid or free state", () => {
    expect(pick()).toBeNull();
    expect(pick({ state: "active", plan: "pro", subscribedPlan: "pro" })).toBeNull();
  });
  it("load error beats everything and is an alert", () => {
    const b = pick({ state: "pastDueGrace", limitReached: true }, { loadError: true, returnFlag: "success" });
    expect(b).toMatchObject({ id: "loadError", role: "alert", retry: true });
  });
  it("load error shows even without a status", () => {
    expect(pickBanner(null, { loadError: true, checkoutError: false, returnFlag: null, processing: false, native: false })).toMatchObject({ id: "loadError" });
  });
  it("checkout error comes next", () => {
    expect(pick({ limitReached: true }, { checkoutError: true })).toMatchObject({ id: "checkoutError", retry: true });
  });
  it("return banners: processing, success, cancelled", () => {
    expect(pick({}, { returnFlag: "success", processing: true })).toMatchObject({ id: "processing", tone: "info" });
    expect(pick({ state: "active", plan: "pro", subscribedPlan: "pro" }, { returnFlag: "success" })).toMatchObject({ id: "success", tone: "ok", plan: "pro" });
    expect(pick({}, { returnFlag: "cancelled" })).toMatchObject({ id: "cancelled", tone: "neutral" });
    expect(pick({}, { returnFlag: "portal" })).toBeNull();
  });
  it("past due, canceling, limit, read-only, not configured, not enforced in that order", () => {
    expect(pick({ state: "pastDueGrace", plan: "pro", subscribedPlan: "pro", graceEndsAt: "2026-12-12T00:00:00.000Z", limitReached: true })).toMatchObject({ id: "pastDue", role: "alert", date: "2026-12-12T00:00:00.000Z" });
    expect(pick({ state: "pastDueExpired", subscribedPlan: "pro" })).toMatchObject({ id: "pastDueExpired", role: "alert", plan: "pro" });
    expect(pick({ state: "canceling", plan: "pro", subscribedPlan: "pro", currentPeriodEnd: "2027-01-04T00:00:00.000Z", limitReached: true })).toMatchObject({ id: "canceling" });
    expect(pick({ limitReached: true, canManage: false, configured: false })).toMatchObject({ id: "limit", limit: 15 });
    expect(pick({ canManage: false, configured: false })).toMatchObject({ id: "readOnly" });
    expect(pick({ configured: false })).toMatchObject({ id: "notConfigured" });
    expect(pick({ enforcement: false })).toMatchObject({ id: "notEnforced" });
  });
  it("the not-enforced banner is only for the free state", () => {
    expect(pick({ enforcement: false, state: "grandfathered" })).toBeNull();
  });
  it("native shows the web-only note instead of purchase hints", () => {
    expect(pick({ configured: false }, { native: true })).toMatchObject({ id: "native" });
  });
});
