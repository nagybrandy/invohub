import { getPublicPayView, startInvoiceCheckout } from "@/lib/payments/online/checkout";
import * as store from "@/lib/payments/online/store";
import { getInvoiceById } from "@/lib/invoices/service";
import type { ConnectStripeLike } from "@/lib/payments/online/stripe";

jest.mock("@/db", () => ({ db: {} }));
jest.mock("@/lib/invoices/service", () => ({ getInvoiceById: jest.fn() }));
jest.mock("@/lib/companies/service", () => ({ getCompanyByUserId: jest.fn(async () => ({ name: "Minta Kft." })) }));
jest.mock("@/lib/payments/online/store", () => ({
  findInvoiceByPayToken: jest.fn(),
  findRecentPendingPayment: jest.fn(async () => null),
  getPaymentAccount: jest.fn(),
  insertOnlinePayment: jest.fn(async () => undefined),
}));

const m = store as jest.Mocked<typeof store>;
const TOKEN = "a".repeat(43);
const NOW = new Date("2026-12-10T12:00:00Z");
const invoice = {
  id: "inv1",
  invoiceNumber: "INV-2026-0007",
  documentType: "invoice",
  status: "unpaid",
  currency: "HUF",
  clientName: "Vevő Bt.",
  issueDate: "2026-12-01",
  dueDate: "2026-12-15",
  lineItems: [{ id: "l", description: "x", quantity: 1, unitPrice: 10000, vatRate: 27, vatCategory: "normal" }],
};
const account = { id: "a", userId: "u1", provider: "stripe", externalAccountId: "acct_1", chargesEnabled: true, detailsSubmitted: true, enabled: true, createdAt: NOW, updatedAt: NOW };

function fakeStripe(): ConnectStripeLike & { created: jest.Mock; retrieved: jest.Mock } {
  const created = jest.fn(async () => ({ id: "cs_new", url: "https://checkout.stripe.com/c/new" }));
  const retrieved = jest.fn(async () => ({ id: "cs_old", status: "open", url: "https://checkout.stripe.com/c/old" }));
  return {
    created,
    retrieved,
    accounts: { create: jest.fn(), retrieve: jest.fn() },
    accountLinks: { create: jest.fn() },
    checkout: { sessions: { create: created, retrieve: retrieved } },
    webhooks: { constructEvent: jest.fn() },
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  m.findInvoiceByPayToken.mockResolvedValue({ id: "inv1", userId: "u1" });
  m.getPaymentAccount.mockResolvedValue(account);
  (getInvoiceById as jest.Mock).mockResolvedValue(invoice);
});

describe("getPublicPayView", () => {
  it("shows a payable invoice with the outstanding amount", async () => {
    const view = await getPublicPayView(TOKEN, true);
    expect(view).toMatchObject({ sellerName: "Minta Kft.", invoiceNumber: "INV-2026-0007", amountDue: 12700, state: "payable" });
  });

  it("is unavailable when the issuer's Stripe account cannot take charges", async () => {
    m.getPaymentAccount.mockResolvedValueOnce({ ...account, chargesEnabled: false });
    expect(await getPublicPayView(TOKEN, true)).toMatchObject({ state: "unavailable", reason: "providerUnavailable" });
  });

  it("reports paid invoices as paid", async () => {
    (getInvoiceById as jest.Mock).mockResolvedValueOnce({ ...invoice, status: "paid" });
    expect(await getPublicPayView(TOKEN, true)).toMatchObject({ state: "paid", amountDue: 0 });
  });

  it("returns null for malformed or unknown tokens", async () => {
    expect(await getPublicPayView("nope", true)).toBeNull();
    expect(m.findInvoiceByPayToken).not.toHaveBeenCalled();
    m.findInvoiceByPayToken.mockResolvedValueOnce(null);
    expect(await getPublicPayView(TOKEN, true)).toBeNull();
  });
});

describe("startInvoiceCheckout", () => {
  it("creates a direct-charge Checkout Session on the connected account for the outstanding amount", async () => {
    const stripe = fakeStripe();
    const result = await startInvoiceCheckout(stripe, { token: TOKEN, baseUrl: "https://app.invohub.hu", configured: true, now: NOW });
    expect(result).toEqual({ ok: true, url: "https://checkout.stripe.com/c/new" });
    const [params, options] = stripe.created.mock.calls[0] as unknown as [Record<string, any>, Record<string, string>]; // eslint-disable-line @typescript-eslint/no-explicit-any
    expect(options.stripeAccount).toBe("acct_1");
    expect(options.idempotencyKey).toMatch(/^invohub-pay-inv1-1270000-/);
    expect(params.line_items[0].price_data).toMatchObject({ currency: "huf", unit_amount: 1270000 });
    expect(params.metadata).toEqual({ invohubInvoiceId: "inv1", invohubUserId: "u1" });
    expect(params.success_url).toBe(`https://app.invohub.hu/pay?token=${TOKEN}&result=success`);
    expect(params).not.toHaveProperty("payment_intent_data.application_fee_amount");
    expect(m.insertOnlinePayment).toHaveBeenCalledWith(expect.objectContaining({ externalId: "cs_new", amount: "12700", currency: "HUF", externalAccountId: "acct_1" }));
  });

  it("hands out a still-open recent session instead of opening a second one", async () => {
    m.findRecentPendingPayment.mockResolvedValueOnce({ externalId: "cs_old", externalAccountId: "acct_1", amount: "12700.00", currency: "HUF" } as never);
    const stripe = fakeStripe();
    const result = await startInvoiceCheckout(stripe, { token: TOKEN, baseUrl: "https://x", configured: true, now: NOW });
    expect(result).toEqual({ ok: true, url: "https://checkout.stripe.com/c/old" });
    expect(stripe.retrieved).toHaveBeenCalledWith("cs_old", {}, { stripeAccount: "acct_1" });
    expect(stripe.created).not.toHaveBeenCalled();
  });

  it("refuses paid invoices and inactive providers", async () => {
    (getInvoiceById as jest.Mock).mockResolvedValueOnce({ ...invoice, status: "paid" });
    expect(await startInvoiceCheckout(fakeStripe(), { token: TOKEN, baseUrl: "https://x", configured: true })).toEqual({ ok: false, status: 409, code: "notPayable" });
    m.getPaymentAccount.mockResolvedValueOnce({ ...account, enabled: false });
    expect(await startInvoiceCheckout(fakeStripe(), { token: TOKEN, baseUrl: "https://x", configured: true })).toEqual({ ok: false, status: 409, code: "notPayable" });
  });

  it("404s on unknown tokens", async () => {
    m.findInvoiceByPayToken.mockResolvedValueOnce(null);
    expect(await startInvoiceCheckout(fakeStripe(), { token: TOKEN, baseUrl: "https://x", configured: true })).toEqual({ ok: false, status: 404, code: "notFound" });
  });
});
