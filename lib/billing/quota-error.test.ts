import { ApiError } from "@/lib/api/client";
import { planQuotaError } from "@/lib/billing/feature-error";

const apiError = (status: number, body: Record<string, unknown>) => new ApiError("x", status, body.code as string, body);

describe("planQuotaError", () => {
  it("maps a 402 planQuotaReached answer to the quota's i18n key and limit", () => {
    expect(planQuotaError(apiError(402, { code: "planQuotaReached", quota: "users", limit: 2 }))).toEqual({
      key: "subscription.quotaReached.users",
      limit: 2,
    });
    expect(planQuotaError(apiError(402, { code: "planQuotaReached", quota: "webshopShops", limit: 0 }))?.key).toBe(
      "subscription.quotaReached.webshopShops",
    );
  });

  it("returns null for anything else", () => {
    expect(planQuotaError(apiError(402, { code: "planQuotaReached", quota: "rockets", limit: 1 }))).toBeNull();
    expect(planQuotaError(apiError(402, { code: "planLimitReached", limit: 15 }))).toBeNull();
    expect(planQuotaError(new Error("x"))).toBeNull();
  });
});
