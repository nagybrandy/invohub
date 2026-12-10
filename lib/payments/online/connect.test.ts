import { getOnlinePaymentStatus, startStripeOnboarding, statusFromAccount } from "@/lib/payments/online/connect";
import * as store from "@/lib/payments/online/store";
import type { ConnectStripeLike } from "@/lib/payments/online/stripe";

jest.mock("@/db", () => ({ db: {} }));
jest.mock("@/lib/payments/online/store", () => ({ getPaymentAccount: jest.fn(), savePaymentAccount: jest.fn(async () => undefined) }));

const m = store as jest.Mocked<typeof store>;
const NOW = new Date();
const row = { id: "a", userId: "u1", provider: "stripe", externalAccountId: "acct_1", chargesEnabled: false, detailsSubmitted: false, enabled: true, createdAt: NOW, updatedAt: NOW };

function fakeStripe() {
  return {
    accounts: { create: jest.fn(async () => ({ id: "acct_1", charges_enabled: false, details_submitted: false })), retrieve: jest.fn(async () => ({ charges_enabled: true, details_submitted: true })) },
    accountLinks: { create: jest.fn(async () => ({ url: "https://connect.stripe.com/setup/x" })) },
    checkout: { sessions: { create: jest.fn(), retrieve: jest.fn() } },
    webhooks: { constructEvent: jest.fn() },
  } satisfies ConnectStripeLike;
}

beforeEach(() => jest.clearAllMocks());

describe("startStripeOnboarding", () => {
  it("creates a Standard-style connected account once, then an onboarding link", async () => {
    m.getPaymentAccount.mockResolvedValueOnce(null).mockResolvedValueOnce(row);
    const stripe = fakeStripe();
    const out = await startStripeOnboarding(stripe, { userId: "u1", email: "a@b.hu", country: "hu", baseUrl: "https://app.invohub.hu/" });
    expect(out.url).toBe("https://connect.stripe.com/setup/x");
    expect(stripe.accounts.create).toHaveBeenCalledWith(
      expect.objectContaining({
        country: "HU",
        email: "a@b.hu",
        controller: { fees: { payer: "account" }, losses: { payments: "stripe" }, stripe_dashboard: { type: "full" } },
      }),
      { idempotencyKey: "invohub-connect-account-u1" }
    );
    expect(m.savePaymentAccount).toHaveBeenCalledWith("u1", "stripe", "acct_1", { chargesEnabled: false, detailsSubmitted: false });
    expect(stripe.accountLinks.create).toHaveBeenCalledWith({
      account: "acct_1",
      refresh_url: "https://app.invohub.hu/settings/payments?stripe=refresh",
      return_url: "https://app.invohub.hu/settings/payments?stripe=return",
      type: "account_onboarding",
    });
  });

  it("reuses an existing connected account", async () => {
    m.getPaymentAccount.mockResolvedValueOnce(row);
    const stripe = fakeStripe();
    await startStripeOnboarding(stripe, { userId: "u1", baseUrl: "https://x" });
    expect(stripe.accounts.create).not.toHaveBeenCalled();
  });
});

describe("getOnlinePaymentStatus", () => {
  it("re-reads Stripe while the account is not chargeable and stores the change", async () => {
    m.getPaymentAccount.mockResolvedValueOnce(row);
    const status = await getOnlinePaymentStatus("u1", { configured: true, stripe: fakeStripe() });
    expect(status).toMatchObject({ connected: true, chargesEnabled: true, active: true });
    expect(m.savePaymentAccount).toHaveBeenCalledWith("u1", "stripe", "acct_1", { chargesEnabled: true, detailsSubmitted: true });
  });

  it("is inactive when not configured, not connected, or switched off", () => {
    expect(statusFromAccount({ ...row, chargesEnabled: true }, false).active).toBe(false);
    expect(statusFromAccount(null, true)).toMatchObject({ connected: false, active: false });
    expect(statusFromAccount({ ...row, chargesEnabled: true, enabled: false }, true).active).toBe(false);
    expect(statusFromAccount({ ...row, chargesEnabled: true }, true).active).toBe(true);
  });
});
