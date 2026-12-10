jest.mock("@/db", () => ({ db: {} }));

import {
  issueSubscriptionInvoice,
  processSubscriptionInvoiceJob,
  runSubscriptionInvoiceJobs,
  type IssueDeps,
} from "@/lib/billing/subscription-invoice";
import type { SubscriptionInvoiceJobRow } from "@/lib/billing/store";

const NOW = new Date("2026-12-10T12:00:00Z");
const PAID_AT = Date.UTC(2026, 11, 10, 11, 59) / 1000;
const ENV = { SUBSCRIPTION_INVOICE_ISSUER_USER_ID: "issuer", STRIPE_PRICE_PRO_MONTHLY: "price_pro_m" };

const job = (over: Partial<SubscriptionInvoiceJobRow> = {}): SubscriptionInvoiceJobRow => ({
  id: "job1",
  userId: "u1",
  stripeInvoiceId: "in_1",
  amountPaid: 760700,
  currency: "huf",
  status: "pending",
  createdAt: NOW,
  issuerUserId: null,
  invoiceId: null,
  lastError: null,
  attempts: 0,
  updatedAt: null,
  issuedAt: null,
  ...over,
});

const issuerCompany = {
  id: "c-issuer",
  userId: "issuer",
  name: "DigitalConto Kft.",
  taxNumber: "32556074-2-13",
  zipCode: "2330",
  city: "Dunaharaszti",
  address: "Kengyel utca 5. 3. ajtó",
  country: "HU",
  vatExempt: false,
  navEnvironment: "test",
};
const buyerCompany = {
  id: "c-u1",
  userId: "u1",
  name: "Minta Mária EV",
  taxNumber: "12345678-1-42",
  zipCode: "1111",
  city: "Budapest",
  address: "Fő utca 1.",
  country: "HU",
};
const stripeInvoice = (over: Record<string, unknown> = {}) => ({
  id: "in_1",
  livemode: false,
  currency: "huf",
  amount_paid: 760700,
  status_transitions: { paid_at: PAID_AT },
  lines: { data: [{ pricing: { price_details: { price: "price_pro_m" } }, period: { start: PAID_AT, end: PAID_AT + 31 * 86400 } }] },
  ...over,
});

const draftInvoice = { id: "inv1", status: "draft", invoiceNumber: "", documentType: "invoice" };
const issuedInvoice = { id: "inv1", status: "sent", invoiceNumber: "DC-2026-001", documentType: "invoice" };

function makeDeps(over: Partial<IssueDeps> = {}) {
  const claimed = job({ status: "processing", updatedAt: NOW, attempts: 1 });
  const updates: unknown[] = [];
  const deps: IssueDeps = {
    env: ENV,
    now: () => NOW,
    store: {
      record: jest.fn(async () => undefined),
      get: jest.fn(async () => job()),
      claim: jest.fn(async () => claimed),
      update: jest.fn(async (_j, patch) => {
        updates.push(patch);
        return true;
      }),
      listRetryable: jest.fn(async () => [job()]),
    },
    retrieveStripeInvoice: jest.fn(async () => stripeInvoice()),
    getCompany: jest.fn(async (userId: string) => (userId === "issuer" ? issuerCompany : buyerCompany)) as never,
    isProfileComplete: jest.fn(() => true),
    getUserEmail: jest.fn(async () => "maria@example.com"),
    createDraft: jest.fn(async () => draftInvoice) as never,
    getInvoice: jest.fn(async () => draftInvoice) as never,
    finalize: jest.fn(async () => ({ ok: true, invoice: issuedInvoice })) as never,
    autoSubmitNav: jest.fn(async () => ({ outcome: "submitted", submission: null })) as never,
    markPaid: jest.fn(async () => ({ ...issuedInvoice, status: "paid" })) as never,
    sendEmail: jest.fn(async () => ({ ok: true })) as never,
    ...over,
  };
  return { deps, updates, claimed };
}

describe("processSubscriptionInvoiceJob", () => {
  it("issues the invoice from the operator account: draft -> finalize -> NAV -> paid -> e-mail", async () => {
    const { deps, updates, claimed } = makeDeps();
    const r = await processSubscriptionInvoiceJob(job(), deps);
    expect(r).toEqual({ status: "issued", invoiceId: "inv1" });

    expect(deps.createDraft).toHaveBeenCalledWith(
      "issuer",
      expect.objectContaining({ clientName: "Minta Mária EV", clientTaxNumber: "12345678-1-42", paymentMethod: "card", status: "draft" })
    );
    // The draft id is persisted before anything that can burn a number.
    expect(updates[0]).toEqual({ invoiceId: "inv1", issuerUserId: "issuer" });
    expect(deps.finalize).toHaveBeenCalledWith("issuer", "inv1");
    expect(deps.autoSubmitNav).toHaveBeenCalledWith("issuer", draftInvoice, issuedInvoice);
    expect(deps.markPaid).toHaveBeenCalledWith("issuer", "inv1", { paidAt: "2026-12-10T11:59:00.000Z", paymentMethod: "card" });
    expect(deps.sendEmail).toHaveBeenCalledWith("issuer", "inv1", "maria@example.com");
    expect(deps.store.update).toHaveBeenLastCalledWith(claimed, { status: "issued", issuedAt: NOW, lastError: null });
  });

  it("waits (claims nothing) while no issuer account is configured", async () => {
    const { deps } = makeDeps({ env: {} });
    expect(await processSubscriptionInvoiceJob(job(), deps)).toEqual({ status: "waiting", reason: "issuerNotConfigured" });
    expect(deps.store.claim).not.toHaveBeenCalled();
  });

  it("does nothing when another run owns the job", async () => {
    const { deps } = makeDeps();
    (deps.store.claim as jest.Mock).mockResolvedValue(null);
    expect(await processSubscriptionInvoiceJob(job(), deps)).toEqual({ status: "busy" });
    expect(deps.createDraft).not.toHaveBeenCalled();
  });

  it("refuses an issuer account that is not DigitalConto Kft. (tax number mismatch)", async () => {
    const { deps } = makeDeps({
      getCompany: jest.fn(async (u: string) => (u === "issuer" ? { ...issuerCompany, taxNumber: "11111111-2-42" } : buyerCompany)) as never,
    });
    expect(await processSubscriptionInvoiceJob(job(), deps)).toEqual({ status: "failed", reason: "issuerMismatch" });
    expect(deps.createDraft).not.toHaveBeenCalled();
    expect(deps.store.update).toHaveBeenCalledWith(expect.anything(), { status: "failed", lastError: "issuerMismatch" });
  });

  it("refuses an issuer with an incomplete profile or flagged alanyi adómentes", async () => {
    const a = makeDeps({ isProfileComplete: jest.fn(() => false) });
    expect(await processSubscriptionInvoiceJob(job(), a.deps)).toEqual({ status: "failed", reason: "issuerProfileIncomplete" });
    const b = makeDeps({
      getCompany: jest.fn(async (u: string) => (u === "issuer" ? { ...issuerCompany, vatExempt: true } : buyerCompany)) as never,
    });
    expect(await processSubscriptionInvoiceJob(job(), b.deps)).toEqual({ status: "failed", reason: "issuerVatExempt" });
  });

  it("never issues a Stripe TEST payment from an issuer that reports to NAV production", async () => {
    const { deps } = makeDeps({
      getCompany: jest.fn(async (u: string) => (u === "issuer" ? { ...issuerCompany, navEnvironment: "production" } : buyerCompany)) as never,
    });
    expect(await processSubscriptionInvoiceJob(job(), deps)).toEqual({ status: "skipped", reason: "testPaymentProductionIssuer" });
    expect(deps.createDraft).not.toHaveBeenCalled();
  });

  it("a LIVE payment is issued whatever the issuer's NAV mode", async () => {
    const { deps } = makeDeps({
      retrieveStripeInvoice: jest.fn(async () => stripeInvoice({ livemode: true })),
      getCompany: jest.fn(async (u: string) => (u === "issuer" ? { ...issuerCompany, navEnvironment: "production" } : buyerCompany)) as never,
    });
    expect(await processSubscriptionInvoiceJob(job(), deps)).toEqual({ status: "issued", invoiceId: "inv1" });
  });

  it("sends a foreign or incomplete buyer to review without creating anything", async () => {
    const { deps } = makeDeps({
      getCompany: jest.fn(async (u: string) => (u === "issuer" ? issuerCompany : { ...buyerCompany, country: "AT" })) as never,
    });
    expect(await processSubscriptionInvoiceJob(job(), deps)).toEqual({ status: "needs_review", reason: "foreignBuyer" });
    expect(deps.createDraft).not.toHaveBeenCalled();
    expect(deps.store.update).toHaveBeenCalledWith(expect.anything(), { status: "needs_review", lastError: "foreignBuyer" });
  });

  it("skips a zero payment (e.g. a 100% coupon)", async () => {
    const { deps } = makeDeps({ retrieveStripeInvoice: jest.fn(async () => stripeInvoice({ amount_paid: 0 })) });
    expect(await processSubscriptionInvoiceJob(job(), deps)).toEqual({ status: "skipped", reason: "nothingPaid" });
  });

  it("resumes a job whose draft already exists instead of creating a second one", async () => {
    const { deps } = makeDeps();
    (deps.store.claim as jest.Mock).mockResolvedValue(job({ status: "processing", updatedAt: NOW, invoiceId: "inv1", issuerUserId: "issuer" }));
    await processSubscriptionInvoiceJob(job({ invoiceId: "inv1" }), deps);
    expect(deps.createDraft).not.toHaveBeenCalled();
    expect(deps.getInvoice).toHaveBeenCalledWith("issuer", "inv1");
    expect(deps.finalize).toHaveBeenCalledWith("issuer", "inv1");
  });

  it("resuming an already-issued invoice never finalizes or e-mails it again", async () => {
    const { deps } = makeDeps({ getInvoice: jest.fn(async () => issuedInvoice) as never });
    (deps.store.claim as jest.Mock).mockResolvedValue(job({ status: "processing", updatedAt: NOW, invoiceId: "inv1", issuerUserId: "issuer" }));
    expect(await processSubscriptionInvoiceJob(job({ invoiceId: "inv1" }), deps)).toEqual({ status: "issued", invoiceId: "inv1" });
    expect(deps.finalize).not.toHaveBeenCalled();
    expect(deps.sendEmail).not.toHaveBeenCalled();
    expect(deps.markPaid).toHaveBeenCalled();
  });

  it("records a finalize refusal as failed (retried later)", async () => {
    const { deps } = makeDeps({ finalize: jest.fn(async () => ({ ok: false, reason: "company_profile_incomplete", missingFields: [] })) as never });
    expect(await processSubscriptionInvoiceJob(job(), deps)).toEqual({ status: "failed", reason: "finalize:company_profile_incomplete" });
  });

  it("an issued invoice whose NAV report failed is still issued, with the NAV problem noted", async () => {
    const { deps, claimed } = makeDeps({ autoSubmitNav: jest.fn(async () => ({ outcome: "failed", submission: null, error: "timeout" })) as never });
    expect(await processSubscriptionInvoiceJob(job(), deps)).toEqual({ status: "issued", invoiceId: "inv1" });
    expect(deps.store.update).toHaveBeenLastCalledWith(claimed, { status: "issued", issuedAt: NOW, lastError: "nav:failed" });
  });

  it("an e-mail failure does not undo the issued invoice", async () => {
    const { deps } = makeDeps({ sendEmail: jest.fn(async () => { throw new Error("smtp"); }) as never });
    expect(await processSubscriptionInvoiceJob(job(), deps)).toEqual({ status: "issued", invoiceId: "inv1" });
  });

  it("an unexpected error marks the job failed and is not thrown", async () => {
    const { deps } = makeDeps({ retrieveStripeInvoice: jest.fn(async () => { throw new Error("stripe down"); }) });
    expect(await processSubscriptionInvoiceJob(job(), deps)).toEqual({ status: "failed", reason: "stripe down" });
    expect(deps.store.update).toHaveBeenCalledWith(expect.anything(), { status: "failed", lastError: "stripe down" });
  });
});

describe("issueSubscriptionInvoice (webhook seam)", () => {
  it("records the job, then processes it", async () => {
    const { deps } = makeDeps();
    const input = { userId: "u1", stripeInvoiceId: "in_1", amountPaid: 760700, currency: "huf" };
    await issueSubscriptionInvoice(input, deps);
    expect(deps.store.record).toHaveBeenCalledWith(input);
    expect(deps.store.get).toHaveBeenCalledWith("in_1");
    expect(deps.finalize).toHaveBeenCalled();
  });

  it("never throws once the job is recorded (the webhook must still answer 200)", async () => {
    const { deps } = makeDeps();
    (deps.store.get as jest.Mock).mockRejectedValue(new Error("db blip"));
    await expect(issueSubscriptionInvoice({ userId: "u1", stripeInvoiceId: "in_1", amountPaid: 1, currency: "huf" }, deps)).resolves.toBeUndefined();
  });
});

describe("runSubscriptionInvoiceJobs (cron)", () => {
  it("processes every retryable job and counts outcomes", async () => {
    const { deps } = makeDeps();
    (deps.store.listRetryable as jest.Mock).mockResolvedValue([job({ id: "a" }), job({ id: "b" })]);
    (deps.store.claim as jest.Mock).mockResolvedValueOnce(job({ id: "a", status: "processing", updatedAt: NOW })).mockResolvedValueOnce(null);
    const r = await runSubscriptionInvoiceJobs(deps);
    expect(r.processed).toBe(2);
    expect(r.counts).toEqual({ issued: 1, busy: 1 });
    expect(r.failures).toEqual([]);
  });

  it("reports failed jobs for alerting", async () => {
    const { deps } = makeDeps({ retrieveStripeInvoice: jest.fn(async () => { throw new Error("boom"); }) });
    const r = await runSubscriptionInvoiceJobs(deps);
    expect(r.failures).toEqual([{ id: "job1", error: expect.any(Error) }]);
  });
});
