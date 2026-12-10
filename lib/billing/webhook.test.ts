jest.mock("@/db", () => ({ db: {} }));
jest.mock("@/lib/billing/store", () => ({
  claimStripeEvent: jest.fn(),
  completeStripeEvent: jest.fn(),
  releaseStripeEvent: jest.fn(),
  getSubscriptionByCustomer: jest.fn(),
  saveSubscription: jest.fn(),
}));
const mockNotifyOnce = jest.fn();
jest.mock("@/lib/notifications/service", () => ({ createNotificationOnce: (...a: unknown[]) => mockNotifyOnce(...a) }));
jest.mock("@/lib/billing/subscription-invoice", () => ({ issueSubscriptionInvoice: jest.fn() }));
const mockRetrieve = jest.fn();
jest.mock("@/lib/billing/stripe-client", () => ({
  getStripe: () => ({ subscriptions: { retrieve: (...a: unknown[]) => mockRetrieve(...a) } }),
}));

import { track } from "@/lib/analytics/track";
import { handleStripeEvent } from "@/lib/billing/webhook";
import { claimStripeEvent, completeStripeEvent, getSubscriptionByCustomer, releaseStripeEvent, saveSubscription } from "@/lib/billing/store";
import { issueSubscriptionInvoice } from "@/lib/billing/subscription-invoice";

const claim = claimStripeEvent as jest.Mock;
const complete = completeStripeEvent as jest.Mock;
const release = releaseStripeEvent as jest.Mock;
const byCustomer = getSubscriptionByCustomer as jest.Mock;
const save = saveSubscription as jest.Mock;
const issue = issueSubscriptionInvoice as jest.Mock;

const ENV = { STRIPE_PRICE_PRO_YEARLY: "price_fake_pro_y", STRIPE_PRICE_ALAP_MONTHLY: "price_fake_alap_m" };
const PERIOD_END = 1798761600; // 2027-01-01T00:00:00Z

const ev = (type: string, object: Record<string, unknown>, created = 1796000000) =>
  ({ id: `evt_${type}`, type, created, data: { object } }) as never;

/** What Stripe returns when we re-fetch the subscription: the CURRENT truth. */
const subObject = (over: Record<string, unknown> = {}) => ({
  id: "sub_1",
  customer: "cus_1",
  status: "active",
  cancel_at_period_end: false,
  metadata: { userId: "u1" },
  items: { data: [{ price: { id: "price_fake_pro_y" }, current_period_end: PERIOD_END }] },
  ...over,
});
const stored = (over: Record<string, unknown> = {}) => ({ userId: "u1", stripeCustomerId: "cus_1", stripeSubscriptionId: "sub_1", status: "active", pastDueSince: null, ...over });

beforeEach(() => {
  jest.resetAllMocks();
  claim.mockResolvedValue(true);
  byCustomer.mockResolvedValue(stored());
  mockRetrieve.mockResolvedValue(subObject());
});

describe("claiming and completing", () => {
  it("is a no-op for a duplicate event", async () => {
    claim.mockResolvedValue(false);
    expect(await handleStripeEvent(ev("customer.subscription.updated", subObject()), { env: ENV })).toBe("duplicate");
    expect(save).not.toHaveBeenCalled();
    expect(issue).not.toHaveBeenCalled();
    expect(complete).not.toHaveBeenCalled();
  });

  it("marks the event completed after handling (so a duplicate is a no-op afterwards)", async () => {
    await handleStripeEvent(ev("customer.subscription.updated", subObject()), { env: ENV });
    expect(complete).toHaveBeenCalledWith("evt_customer.subscription.updated");
  });

  it("ignores (and completes) event types it does not handle", async () => {
    expect(await handleStripeEvent(ev("charge.refunded", {}), { env: ENV })).toBe("ignored");
    expect(save).not.toHaveBeenCalled();
    expect(complete).toHaveBeenCalled();
  });

  it("releases the claim and rethrows when processing fails, so Stripe retries; never completes it", async () => {
    save.mockRejectedValue(new Error("db down"));
    await expect(handleStripeEvent(ev("customer.subscription.updated", subObject()), { env: ENV })).rejects.toThrow("db down");
    expect(release).toHaveBeenCalledWith("evt_customer.subscription.updated");
    expect(complete).not.toHaveBeenCalled();
  });
});

describe("state transitions use the CURRENT Stripe state, not the event payload", () => {
  it.each(["customer.subscription.created", "customer.subscription.updated"])("%s re-fetches the subscription and writes plan, interval, status and period end", async (type) => {
    mockRetrieve.mockResolvedValue(subObject({ cancel_at_period_end: true }));
    // the (possibly stale) payload claims something else entirely
    await handleStripeEvent(ev(type, subObject({ status: "past_due", items: { data: [{ price: { id: "price_fake_alap_m" } }] } })), { env: ENV });
    expect(mockRetrieve).toHaveBeenCalledWith("sub_1");
    expect(save).toHaveBeenCalledWith(
      "u1",
      "cus_1",
      expect.objectContaining({
        stripeSubscriptionId: "sub_1",
        plan: "pro",
        interval: "yearly",
        status: "active",
        cancelAtPeriodEnd: true,
        currentPeriodEnd: new Date(PERIOD_END * 1000),
        pastDueSince: null,
      })
    );
  });

  it("a late customer.subscription.updated (active) cannot resurrect a subscription Stripe now reports canceled", async () => {
    mockRetrieve.mockResolvedValue(subObject({ status: "canceled" }));
    await handleStripeEvent(ev("customer.subscription.updated", subObject({ status: "active" })), { env: ENV });
    expect(save).toHaveBeenCalledWith("u1", "cus_1", expect.objectContaining({ plan: "free", status: "canceled", cancelAtPeriodEnd: false }));
  });

  it("a late checkout.session.completed does not resurrect a cancelled plan", async () => {
    byCustomer.mockResolvedValue(stored({ status: "canceled" }));
    mockRetrieve.mockResolvedValue(subObject({ status: "canceled" }));
    await handleStripeEvent(
      ev("checkout.session.completed", { client_reference_id: "u1", customer: "cus_1", subscription: "sub_1", metadata: { userId: "u1", plan: "pro", interval: "yearly" } }),
      { env: ENV }
    );
    expect(mockRetrieve).toHaveBeenCalledWith("sub_1");
    const patch = save.mock.calls[0][2];
    expect(patch).toMatchObject({ status: "canceled", plan: "free" });
  });

  it("checkout.session.completed links customer + subscription and applies the current state", async () => {
    byCustomer.mockResolvedValue(null);
    await handleStripeEvent(
      ev("checkout.session.completed", { client_reference_id: "u1", customer: "cus_1", subscription: "sub_1", metadata: { userId: "u1", plan: "pro", interval: "yearly" } }),
      { env: ENV }
    );
    expect(save).toHaveBeenCalledWith("u1", "cus_1", expect.objectContaining({ stripeSubscriptionId: "sub_1", plan: "pro", interval: "yearly", status: "active" }));
  });

  it("records subscription_started with plan and interval only", async () => {
    byCustomer.mockResolvedValue(null);
    await handleStripeEvent(
      ev("checkout.session.completed", { client_reference_id: "u1", customer: "cus_1", subscription: "sub_1", metadata: { userId: "u1", plan: "pro", interval: "yearly" } }),
      { env: ENV }
    );
    expect(track).toHaveBeenCalledWith("subscription_started", { userId: "u1", platform: "server" }, { plan: "pro", interval: "yearly" });
  });

  it("checkout.session.completed without an account reference changes nothing", async () => {
    await handleStripeEvent(ev("checkout.session.completed", { customer: "cus_1", subscription: "sub_1", metadata: {} }), { env: ENV });
    expect(save).not.toHaveBeenCalled();
  });

  it("an event for a subscription that is not the stored current live one is ignored", async () => {
    byCustomer.mockResolvedValue(stored({ stripeSubscriptionId: "sub_current", status: "active" }));
    mockRetrieve.mockResolvedValue(subObject({ id: "sub_old", status: "active" }));
    await handleStripeEvent(ev("customer.subscription.updated", subObject({ id: "sub_old" })), { env: ENV });
    expect(save).not.toHaveBeenCalled();
  });

  it("a new subscription is accepted once the stored one has ended", async () => {
    byCustomer.mockResolvedValue(stored({ stripeSubscriptionId: "sub_old", status: "canceled" }));
    mockRetrieve.mockResolvedValue(subObject({ id: "sub_new" }));
    await handleStripeEvent(ev("customer.subscription.created", subObject({ id: "sub_new" })), { env: ENV });
    expect(save).toHaveBeenCalledWith("u1", "cus_1", expect.objectContaining({ stripeSubscriptionId: "sub_new", status: "active" }));
  });

  it("past_due starts the grace clock once and keeps the original start on later events", async () => {
    mockRetrieve.mockResolvedValue(subObject({ status: "past_due" }));
    await handleStripeEvent(ev("customer.subscription.updated", subObject(), 1796000000), { env: ENV });
    expect(save).toHaveBeenCalledWith("u1", "cus_1", expect.objectContaining({ status: "past_due", pastDueSince: new Date(1796000000 * 1000) }));

    save.mockClear();
    const earlier = new Date("2026-12-01T00:00:00Z");
    byCustomer.mockResolvedValue(stored({ status: "past_due", pastDueSince: earlier }));
    await handleStripeEvent(ev("customer.subscription.updated", subObject(), 1796000000), { env: ENV });
    expect(save).toHaveBeenCalledWith("u1", "cus_1", expect.objectContaining({ pastDueSince: earlier }));
  });

  it("an unknown price keeps the existing plan rather than guessing", async () => {
    mockRetrieve.mockResolvedValue(subObject({ items: { data: [{ price: { id: "price_other" }, current_period_end: PERIOD_END }] } }));
    await handleStripeEvent(ev("customer.subscription.updated", subObject()), { env: ENV });
    expect(save.mock.calls[0][2]).not.toHaveProperty("plan");
  });
});

describe("customer.subscription.deleted", () => {
  it("ends the plan when it is the stored current subscription", async () => {
    await handleStripeEvent(ev("customer.subscription.deleted", subObject({ status: "canceled" })), { env: ENV });
    expect(save).toHaveBeenCalledWith("u1", "cus_1", expect.objectContaining({ plan: "free", status: "canceled", cancelAtPeriodEnd: false, pastDueSince: null }));
  });

  it("records subscription_canceled", async () => {
    await handleStripeEvent(ev("customer.subscription.deleted", subObject({ status: "canceled" })), { env: ENV });
    expect(track).toHaveBeenCalledWith("subscription_canceled", { userId: "u1", platform: "server" });
  });

  it("ignores a deleted event of a subscription that is not the stored current one", async () => {
    byCustomer.mockResolvedValue(stored({ stripeSubscriptionId: "sub_current" }));
    await handleStripeEvent(ev("customer.subscription.deleted", subObject({ id: "sub_old", status: "canceled" })), { env: ENV });
    expect(save).not.toHaveBeenCalled();
  });
});

describe("invoices", () => {
  it("invoice.paid applies the subscription's current state, clears nothing blindly, and hands off to the invoice seam", async () => {
    await handleStripeEvent(ev("invoice.paid", { id: "in_1", customer: "cus_1", subscription: "sub_1", amount_paid: 7607, currency: "huf" }), { env: ENV });
    expect(mockRetrieve).toHaveBeenCalledWith("sub_1");
    expect(save).toHaveBeenCalledWith("u1", "cus_1", expect.objectContaining({ status: "active", pastDueSince: null }));
    expect(issue).toHaveBeenCalledWith({ userId: "u1", stripeInvoiceId: "in_1", amountPaid: 7607, currency: "huf" });
  });

  it("a late invoice.paid cannot reactivate a subscription Stripe now reports canceled", async () => {
    mockRetrieve.mockResolvedValue(subObject({ status: "canceled" }));
    await handleStripeEvent(ev("invoice.paid", { id: "in_1", customer: "cus_1", subscription: "sub_1", amount_paid: 1, currency: "huf" }), { env: ENV });
    expect(save).toHaveBeenCalledWith("u1", "cus_1", expect.objectContaining({ status: "canceled", plan: "free" }));
  });

  it("invoice.paid for an old subscription still records the money received but leaves the account state alone", async () => {
    byCustomer.mockResolvedValue(stored({ stripeSubscriptionId: "sub_current" }));
    await handleStripeEvent(ev("invoice.paid", { id: "in_9", customer: "cus_1", subscription: "sub_old", amount_paid: 5, currency: "huf" }), { env: ENV });
    expect(save).not.toHaveBeenCalled();
    expect(issue).toHaveBeenCalledWith(expect.objectContaining({ stripeInvoiceId: "in_9" }));
  });

  it("invoice.payment_failed marks past_due (from Stripe's current state) and starts the 7-day grace clock", async () => {
    mockRetrieve.mockResolvedValue(subObject({ status: "past_due" }));
    await handleStripeEvent(ev("invoice.payment_failed", { id: "in_2", customer: "cus_1", subscription: "sub_1" }, 1796000000), { env: ENV });
    expect(save).toHaveBeenCalledWith("u1", "cus_1", expect.objectContaining({ status: "past_due", pastDueSince: new Date(1796000000 * 1000) }));
    expect(issue).not.toHaveBeenCalled();
  });

  it("records payment_failed", async () => {
    mockRetrieve.mockResolvedValue(subObject({ status: "past_due" }));
    await handleStripeEvent(ev("invoice.payment_failed", { id: "in_2", customer: "cus_1", subscription: "sub_1" }), { env: ENV });
    expect(track).toHaveBeenCalledWith("payment_failed", { userId: "u1", platform: "server" });
  });

  it("a stale invoice.payment_failed does not downgrade a subscription that is active again", async () => {
    mockRetrieve.mockResolvedValue(subObject({ status: "active" }));
    await handleStripeEvent(ev("invoice.payment_failed", { id: "in_2", customer: "cus_1", subscription: "sub_1" }), { env: ENV });
    expect(save).toHaveBeenCalledWith("u1", "cus_1", expect.objectContaining({ status: "active", pastDueSince: null }));
  });

  it("events for an unknown customer are ignored without error", async () => {
    byCustomer.mockResolvedValue(null);
    await handleStripeEvent(ev("invoice.paid", { id: "in_3", customer: "cus_x", subscription: "sub_1", amount_paid: 1 }), { env: ENV });
    expect(save).not.toHaveBeenCalled();
    expect(issue).not.toHaveBeenCalled();
  });
});

describe("a second subscription for an account that already has a live one", () => {
  beforeEach(() => {
    byCustomer.mockResolvedValue(stored({ stripeSubscriptionId: "sub_current", status: "active" }));
    mockRetrieve.mockResolvedValue(subObject({ id: "sub_2" }));
  });
  const notified = () =>
    expect(mockNotifyOnce).toHaveBeenCalledWith(
      "u1",
      expect.objectContaining({ type: "system", title: "Duplikált előfizetés – ellenőrizd a Stripe-ban", referenceKey: "dup-sub:sub_2", href: "/settings/subscription" })
    );

  it("checkout.session.completed does not overwrite the account but notifies the owner", async () => {
    await handleStripeEvent(ev("checkout.session.completed", { client_reference_id: "u1", customer: "cus_1", subscription: "sub_2", metadata: {} }), { env: ENV });
    expect(save).not.toHaveBeenCalled();
    notified();
  });
  it("customer.subscription.created notifies for a live duplicate", async () => {
    await handleStripeEvent(ev("customer.subscription.created", subObject({ id: "sub_2" })), { env: ENV });
    expect(save).not.toHaveBeenCalled();
    notified();
  });
  it("does not notify for a duplicate that is already ended", async () => {
    await handleStripeEvent(ev("customer.subscription.updated", subObject({ id: "sub_2", status: "canceled" })), { env: ENV });
    expect(mockNotifyOnce).not.toHaveBeenCalled();
  });
  it("does not notify when the new subscription legitimately replaces a canceled one", async () => {
    byCustomer.mockResolvedValue(stored({ stripeSubscriptionId: "sub_old", status: "canceled" }));
    await handleStripeEvent(ev("customer.subscription.created", subObject({ id: "sub_2" })), { env: ENV });
    expect(mockNotifyOnce).not.toHaveBeenCalled();
    expect(save).toHaveBeenCalled();
  });
  it("a failing notification never fails (and re-queues) the webhook", async () => {
    mockNotifyOnce.mockRejectedValue(new Error("db down"));
    const spy = jest.spyOn(console, "error").mockImplementation(() => undefined);
    await expect(handleStripeEvent(ev("customer.subscription.created", subObject({ id: "sub_2" })), { env: ENV })).resolves.toBe("processed");
    spy.mockRestore();
  });
});
