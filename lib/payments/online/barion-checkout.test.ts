import { startBarionCheckout, syncReturnedBarionPayments, verifyBarionPayment } from "@/lib/payments/online/barion-checkout";
import * as store from "@/lib/payments/online/store";
import * as checkout from "@/lib/payments/online/checkout";
import { createNotificationOnce } from "@/lib/notifications/service";

jest.mock("@/db", () => ({ db: {} }));
jest.mock("@/lib/notifications/service", () => ({ createNotificationOnce: jest.fn(async () => true) }));
jest.mock("@/lib/payments/online/checkout", () => ({ loadByToken: jest.fn() }));
jest.mock("@/lib/payments/online/barion", () => ({
  ...jest.requireActual("@/lib/payments/online/barion"),
  openBarionPosKey: jest.fn(() => "POSKEY"),
}));
jest.mock("@/lib/payments/online/store", () => ({
  closePendingOnlinePayment: jest.fn(async () => undefined),
  getOnlinePaymentByExternalId: jest.fn(),
  getPaymentAccount: jest.fn(),
  insertOnlinePayment: jest.fn(async () => undefined),
  listPendingPayments: jest.fn(async () => []),
  settleOnlinePayment: jest.fn(async () => "settled"),
}));

const m = store as jest.Mocked<typeof store>;
const load = checkout.loadByToken as jest.Mock;
const NOW = new Date();
const barionRow = { id: "b", userId: "u1", provider: "barion", externalAccountId: "shop@example.hu", secret: "sealed", chargesEnabled: true, detailsSubmitted: true, enabled: true, createdAt: NOW, updatedAt: NOW };
const invoice = {
  id: "inv1",
  invoiceNumber: "INV-1",
  documentType: "invoice",
  status: "unpaid",
  currency: "HUF",
  language: "hu",
  lineItems: [{ id: "l", description: "x", quantity: 1, unitPrice: 10000.3, vatRate: 27, vatCategory: "normal" }],
};
const loaded = { userId: "u1", invoice, sellerName: "Minta Kft.", accountId: null, barion: barionRow, providers: ["barion"] };
const payment = { id: "op1", userId: "u1", invoiceId: "inv1", provider: "barion", externalAccountId: "shop@example.hu", externalId: "pid1", amount: "12700.38", currency: "HUF", status: "pending", paidAt: null, createdAt: NOW, updatedAt: NOW };
const ok = (body: unknown) => Promise.resolve({ ok: true, status: 200, json: async () => body });

beforeEach(() => {
  jest.clearAllMocks();
  load.mockResolvedValue(loaded);
  m.getOnlinePaymentByExternalId.mockResolvedValue(payment);
  m.getPaymentAccount.mockResolvedValue(barionRow);
});

describe("startBarionCheckout", () => {
  it("starts a Barion payment for the outstanding amount and records it", async () => {
    const fetch = jest.fn(() => ok({ PaymentId: "pid1", GatewayUrl: "https://secure.test.barion.com/Pay?id=pid1" }));
    const out = await startBarionCheckout({ token: "t", baseUrl: "https://app.invohub.hu", configured: true }, { fetch, env: {} });
    expect(out).toEqual({ ok: true, url: "https://secure.test.barion.com/Pay?id=pid1" });
    const body = JSON.parse((fetch.mock.calls[0] as unknown as [string, { body: string }])[1].body);
    expect(body.Transactions[0]).toMatchObject({ Payee: "shop@example.hu", Total: 12700 });
    expect(body.RedirectUrl).toBe("https://app.invohub.hu/pay?token=t&result=barion");
    expect(body.CallbackUrl).toBe("https://app.invohub.hu/api/pay/barion-callback");
    expect(m.insertOnlinePayment).toHaveBeenCalledWith(expect.objectContaining({ id: body.PaymentRequestId, provider: "barion", externalId: "pid1", amount: "12700.38", currency: "HUF" }));
  });

  it("refuses when Barion is not an active provider", async () => {
    load.mockResolvedValueOnce({ ...loaded, providers: ["stripe"] });
    expect(await startBarionCheckout({ token: "t", baseUrl: "https://x", configured: true }, { fetch: jest.fn(), env: {} })).toEqual({ ok: false, status: 409, code: "notPayable" });
    load.mockResolvedValueOnce(null);
    expect(await startBarionCheckout({ token: "t", baseUrl: "https://x", configured: true })).toEqual({ ok: false, status: 404, code: "notFound" });
  });
});

describe("verifyBarionPayment", () => {
  const state = (body: Record<string, unknown>) => jest.fn(() => ok(body));

  it("settles only a Succeeded payment with the expected total and currency", async () => {
    const fetch = state({ Status: "Succeeded", Total: 12700, Currency: "HUF", CompletedAt: "2026-12-10T12:00:00Z" });
    await expect(verifyBarionPayment("pid1", { fetch, env: {} })).resolves.toBe("settled");
    expect(fetch).toHaveBeenCalledWith("https://api.test.barion.com/v4/Payment/pid1/PaymentState", { method: "GET", headers: { "x-pos-key": "POSKEY" } });
    expect(m.settleOnlinePayment).toHaveBeenCalledWith(payment, new Date("2026-12-10T12:00:00Z"));
    expect(createNotificationOnce).toHaveBeenCalledWith("u1", expect.objectContaining({ referenceKey: "online-payment:op1" }));
  });

  it("does not settle a mismatched amount, a pending payment, or an unknown id", async () => {
    await expect(verifyBarionPayment("pid1", { fetch: state({ Status: "Succeeded", Total: 100, Currency: "HUF" }), env: {} })).resolves.toBe("mismatch");
    await expect(verifyBarionPayment("pid1", { fetch: state({ Status: "Started", Total: 12700, Currency: "HUF" }), env: {} })).resolves.toBe("pending");
    m.getOnlinePaymentByExternalId.mockResolvedValueOnce(null);
    await expect(verifyBarionPayment("nope", { fetch: jest.fn(), env: {} })).resolves.toBe("unknown");
    expect(m.settleOnlinePayment).not.toHaveBeenCalled();
  });

  it("closes canceled/expired/failed payments", async () => {
    await expect(verifyBarionPayment("pid1", { fetch: state({ Status: "Canceled" }), env: {} })).resolves.toBe("closed");
    expect(m.closePendingOnlinePayment).toHaveBeenCalledWith("barion", "pid1", "expired");
    await verifyBarionPayment("pid1", { fetch: state({ Status: "Failed" }), env: {} });
    expect(m.closePendingOnlinePayment).toHaveBeenCalledWith("barion", "pid1", "failed");
  });

  it("skips Barion entirely for an already paid row", async () => {
    m.getOnlinePaymentByExternalId.mockResolvedValueOnce({ ...payment, status: "paid" });
    const fetch = jest.fn();
    await expect(verifyBarionPayment("pid1", { fetch, env: {} })).resolves.toBe("alreadySettled");
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("syncReturnedBarionPayments", () => {
  it("verifies the invoice's recent pending Barion payments", async () => {
    m.listPendingPayments.mockResolvedValueOnce([payment]);
    const fetch = jest.fn(() => ok({ Status: "Succeeded", Total: 12700, Currency: "HUF" }));
    await syncReturnedBarionPayments("t", true, { fetch, env: {} });
    expect(m.listPendingPayments).toHaveBeenCalledWith("inv1", "barion", expect.any(Date));
    expect(m.settleOnlinePayment).toHaveBeenCalled();
  });
});
