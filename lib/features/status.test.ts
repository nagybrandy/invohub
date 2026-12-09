import { FEATURE_STATUS } from "@/lib/features/status";

describe("FEATURE_STATUS", () => {
  it("only holds valid statuses", () => {
    for (const v of Object.values(FEATURE_STATUS)) expect(["live", "comingSoon", "hidden"]).toContain(v);
  });
  it("keeps unshipped features out of 'live'", () => {
    expect(FEATURE_STATUS.bankMatching).toBe("comingSoon");
    expect(FEATURE_STATUS.aiAssistant).toBe("comingSoon");
    expect(FEATURE_STATUS.webshop).toBe("comingSoon");
    expect(FEATURE_STATUS.subscriptionInvoice).toBe("hidden");
  });
});
