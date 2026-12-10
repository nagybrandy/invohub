import { handleConnectEvent, type ConnectEventLike } from "@/lib/payments/online/webhook";
import * as billingStore from "@/lib/billing/store";
import * as store from "@/lib/payments/online/store";
import { createNotificationOnce } from "@/lib/notifications/service";

jest.mock("@/db", () => ({ db: {} }));
jest.mock("@/db/transaction", () => ({ runInTransaction: jest.fn() }));
jest.mock("@/lib/billing/store", () => ({
  claimStripeEvent: jest.fn(async () => true),
  completeStripeEvent: jest.fn(async () => undefined),
  releaseStripeEvent: jest.fn(async () => undefined),
}));
jest.mock("@/lib/notifications/service", () => ({ createNotificationOnce: jest.fn(async () => true) }));
jest.mock("@/lib/payments/online/store", () => ({
  closePendingOnlinePayment: jest.fn(async () => undefined),
  getOnlinePaymentByExternalId: jest.fn(),
  settleOnlinePayment: jest.fn(async () => "settled"),
  updatePaymentAccountByExternalId: jest.fn(async () => undefined),
}));

const m = store as jest.Mocked<typeof store>;
const payment = {
  id: "op1",
  userId: "u1",
  invoiceId: "inv1",
  provider: "stripe",
  externalAccountId: "acct_1",
  externalId: "cs_1",
  amount: "12700.00",
  currency: "HUF",
  status: "pending",
  paidAt: null,
  createdAt: new Date(),
  updatedAt: new Date(),
};
const completed = (over: Record<string, unknown> = {}, account = "acct_1"): ConnectEventLike => ({
  id: "evt_1",
  type: "checkout.session.completed",
  account,
  created: 1_765_000_000,
  data: { object: { id: "cs_1", payment_status: "paid", amount_total: 1270000, currency: "huf", ...over } },
});

beforeEach(() => {
  jest.clearAllMocks();
  m.getOnlinePaymentByExternalId.mockResolvedValue(payment);
});

describe("handleConnectEvent", () => {
  it("settles a paid checkout and notifies the issuer once", async () => {
    await expect(handleConnectEvent(completed())).resolves.toBe("processed");
    expect(m.settleOnlinePayment).toHaveBeenCalledWith(payment, new Date(1_765_000_000_000));
    expect(createNotificationOnce).toHaveBeenCalledWith("u1", expect.objectContaining({ referenceKey: "online-payment:op1", href: "/invoices/inv1" }));
    expect(billingStore.completeStripeEvent).toHaveBeenCalledWith("evt_1");
  });

  it("does not notify again when the payment was already settled", async () => {
    m.settleOnlinePayment.mockResolvedValueOnce("alreadySettled");
    await handleConnectEvent(completed());
    expect(createNotificationOnce).not.toHaveBeenCalled();
  });

  it("waits for async methods that are not paid yet", async () => {
    await expect(handleConnectEvent(completed({ payment_status: "unpaid" }))).resolves.toBe("ignored");
    expect(m.settleOnlinePayment).not.toHaveBeenCalled();
  });

  it("settles on async_payment_succeeded", async () => {
    await handleConnectEvent({ ...completed(), type: "checkout.session.async_payment_succeeded" });
    expect(m.settleOnlinePayment).toHaveBeenCalled();
  });

  it.each([
    ["another connected account", completed({}, "acct_other")],
    ["a different amount", completed({ amount_total: 100 })],
    ["a different currency", completed({ currency: "eur" })],
    ["no account", { ...completed(), account: null }],
  ])("rejects an event from %s without touching the invoice", async (_label, event) => {
    await expect(handleConnectEvent(event)).resolves.toBe("rejected");
    expect(m.settleOnlinePayment).not.toHaveBeenCalled();
  });

  it("ignores checkouts InvoHub did not create", async () => {
    m.getOnlinePaymentByExternalId.mockResolvedValueOnce(null);
    await expect(handleConnectEvent(completed())).resolves.toBe("ignored");
    expect(m.settleOnlinePayment).not.toHaveBeenCalled();
  });

  it("closes expired and failed checkouts", async () => {
    await handleConnectEvent({ ...completed(), type: "checkout.session.expired" });
    expect(m.closePendingOnlinePayment).toHaveBeenCalledWith("stripe", "cs_1", "expired");
    await handleConnectEvent({ ...completed(), id: "evt_2", type: "checkout.session.async_payment_failed" });
    expect(m.closePendingOnlinePayment).toHaveBeenCalledWith("stripe", "cs_1", "failed");
  });

  it("syncs account.updated flags", async () => {
    await handleConnectEvent({ id: "evt_3", type: "account.updated", account: "acct_1", data: { object: { charges_enabled: true, details_submitted: true } } });
    expect(m.updatePaymentAccountByExternalId).toHaveBeenCalledWith("stripe", "acct_1", { chargesEnabled: true, detailsSubmitted: true });
  });

  it("skips duplicates and unhandled types", async () => {
    (billingStore.claimStripeEvent as jest.Mock).mockResolvedValueOnce(false);
    await expect(handleConnectEvent(completed())).resolves.toBe("duplicate");
    await expect(handleConnectEvent({ ...completed(), type: "charge.refunded" })).resolves.toBe("ignored");
    expect(m.settleOnlinePayment).not.toHaveBeenCalled();
  });

  it("releases the claim when handling fails so Stripe retries", async () => {
    m.settleOnlinePayment.mockRejectedValueOnce(new Error("db down"));
    await expect(handleConnectEvent(completed())).rejects.toThrow("db down");
    expect(billingStore.releaseStripeEvent).toHaveBeenCalledWith("evt_1");
  });
});
