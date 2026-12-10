import { ApiError } from "@/lib/api/client";
import { planFeatureErrorKey } from "@/lib/billing/feature-error";

const apiError = (status: number, body: unknown) => {
  const b = body as { error?: string; code?: string };
  return new ApiError(b.error ?? "x", status, b.code, body);
};

describe("planFeatureErrorKey", () => {
  it("maps a 402 planFeatureNotIncluded answer to the feature's i18n key", () => {
    expect(planFeatureErrorKey(apiError(402, { code: "planFeatureNotIncluded", feature: "api" }))).toBe("subscription.featureNotIncluded.api");
    expect(planFeatureErrorKey(apiError(402, { code: "planFeatureNotIncluded", feature: "bankMatching" }))).toBe(
      "subscription.featureNotIncluded.bankMatching",
    );
  });

  it("returns null for anything else", () => {
    expect(planFeatureErrorKey(apiError(402, { code: "planLimitReached", limit: 15 }))).toBeNull();
    expect(planFeatureErrorKey(apiError(402, { code: "planFeatureNotIncluded", feature: "teleport" }))).toBeNull();
    expect(planFeatureErrorKey(apiError(400, { code: "planFeatureNotIncluded", feature: "api" }))).toBeNull();
    expect(planFeatureErrorKey(new Error("x"))).toBeNull();
  });
});
