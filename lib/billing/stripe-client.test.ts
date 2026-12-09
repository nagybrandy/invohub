jest.mock(
  "stripe",
  () => {
    throw new Error("Cannot load stripe");
  },
  { virtual: true }
);

import { BillingNotConfiguredError, getStripe } from "@/lib/billing/stripe-client";

describe("getStripe", () => {
  it("throws BillingNotConfiguredError without a key", () => {
    expect(() => getStripe({})).toThrow(BillingNotConfiguredError);
  });

  it("throws BillingNotConfiguredError (-> 503, not 500) when the stripe module cannot be loaded", () => {
    expect(() => getStripe({ STRIPE_SECRET_KEY: "sk_test_fake" })).toThrow(BillingNotConfiguredError);
  });
});
