import { FEATURE_STATUS } from "@/lib/features/status";

describe("FEATURE_STATUS", () => {
  it("only holds valid statuses", () => {
    for (const v of Object.values(FEATURE_STATUS)) expect(["live", "comingSoon", "hidden"]).toContain(v);
  });
  it("shows the shipped bank matching, AI assistant and webshop as live (owner sign-off 2026-12-10)", () => {
    expect(FEATURE_STATUS.bankMatching).toBe("live");
    expect(FEATURE_STATUS.aiAssistant).toBe("live");
    expect(FEATURE_STATUS.webshop).toBe("live");
  });
  it("keeps the tax-gated subscription invoice hidden", () => {
    expect(FEATURE_STATUS.subscriptionInvoice).toBe("hidden");
  });
});
