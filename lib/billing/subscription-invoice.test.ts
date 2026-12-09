jest.mock("@/db", () => ({ db: {} }));
jest.mock("@/lib/billing/store", () => ({ recordSubscriptionInvoiceJob: jest.fn() }));

import { issueSubscriptionInvoice } from "@/lib/billing/subscription-invoice";
import { recordSubscriptionInvoiceJob } from "@/lib/billing/store";

describe("issueSubscriptionInvoice (seam)", () => {
  it("only records a pending job and issues nothing", async () => {
    const input = { userId: "u1", stripeInvoiceId: "in_1", amountPaid: 7607, currency: "huf" };
    await issueSubscriptionInvoice(input);
    expect(recordSubscriptionInvoiceJob).toHaveBeenCalledWith(input);
  });
});
