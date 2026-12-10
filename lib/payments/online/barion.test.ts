import {
  barionAmount,
  getBarionPaymentState,
  startBarionPayment,
  validateBarionCredentials,
} from "@/lib/payments/online/barion";

const ok = (body: unknown) => Promise.resolve({ ok: true, status: 200, json: async () => body });
const bad = (status: number, body: unknown) => Promise.resolve({ ok: false, status, json: async () => body });
const POS = "0123456789abcdef0123456789abcdef";
const input = {
  posKey: POS,
  payee: "shop@example.hu",
  paymentRequestId: "op_1",
  amount: 12700.4,
  currency: "HUF",
  invoiceNumber: "INV-2026-0007",
  itemName: "Minta Kft. – INV-2026-0007",
  locale: "hu" as const,
  redirectUrl: "https://app/pay?token=t&result=barion",
  callbackUrl: "https://app/api/pay/barion-callback",
};

describe("barionAmount", () => {
  it("rounds HUF to whole forints and others to cents", () => {
    expect(barionAmount(12700.4, "HUF")).toBe(12700);
    expect(barionAmount(10.555, "EUR")).toBe(10.56);
  });
});

describe("validateBarionCredentials", () => {
  it("accepts a POSKey and payee e-mail", () => {
    expect(validateBarionCredentials({ posKey: ` ${POS} `, payee: "Shop@Example.hu" })).toEqual({ ok: true, value: { posKey: POS, payee: "shop@example.hu" } });
  });
  it("names the bad field", () => {
    expect(validateBarionCredentials({ posKey: "x", payee: "a@b.hu" })).toEqual({ ok: false, field: "posKey" });
    expect(validateBarionCredentials({ posKey: POS, payee: "nope" })).toEqual({ ok: false, field: "payee" });
  });
});

describe("startBarionPayment", () => {
  it("posts Payment/Start v2 to the sandbox with the POSKey header and payee transaction", async () => {
    const fetch = jest.fn(() => ok({ PaymentId: "pid1", GatewayUrl: "https://secure.test.barion.com/Pay?id=pid1", Status: "Prepared" }));
    const out = await startBarionPayment(input, { fetch, env: {} });
    expect(out).toEqual({ paymentId: "pid1", gatewayUrl: "https://secure.test.barion.com/Pay?id=pid1" });
    const [url, init] = fetch.mock.calls[0] as unknown as [string, { headers: Record<string, string>; body: string }];
    expect(url).toBe("https://api.test.barion.com/v2/Payment/Start");
    expect(init.headers["x-pos-key"]).toBe(POS);
    const body = JSON.parse(init.body);
    expect(body).toMatchObject({ PaymentType: "Immediate", PaymentRequestId: "op_1", Currency: "HUF", Locale: "hu-HU", CallbackUrl: input.callbackUrl });
    expect(body.Transactions[0]).toMatchObject({ Payee: "shop@example.hu", Total: 12700 });
  });

  it("builds the gateway URL when Barion omits it, and throws on errors", async () => {
    const out = await startBarionPayment(input, { fetch: () => ok({ PaymentId: "p2" }), env: { BARION_WEB_BASE: "https://secure.barion.com/Pay" } });
    expect(out.gatewayUrl).toBe("https://secure.barion.com/Pay?id=p2");
    await expect(startBarionPayment(input, { fetch: () => bad(400, { Errors: [{ ErrorCode: "InvalidPosKey" }] }), env: {} })).rejects.toThrow("InvalidPosKey");
  });
});

describe("getBarionPaymentState", () => {
  it("reads PaymentState v4", async () => {
    const fetch = jest.fn(() => ok({ Status: "Succeeded", Total: 12700, Currency: "HUF", CompletedAt: "2026-12-10T12:00:00" }));
    await expect(getBarionPaymentState(POS, "pid1", { fetch, env: {} })).resolves.toEqual({ status: "Succeeded", total: 12700, currency: "HUF", completedAt: "2026-12-10T12:00:00" });
    expect(fetch).toHaveBeenCalledWith("https://api.test.barion.com/v4/Payment/pid1/PaymentState", { method: "GET", headers: { "x-pos-key": POS } });
  });
  it("throws when Barion answers an error", async () => {
    await expect(getBarionPaymentState(POS, "x", { fetch: () => bad(401, {}), env: {} })).rejects.toThrow();
  });
});
