import { payLinkForEmail, serverAppBaseUrl } from "@/lib/payments/online/pay-link";
import * as store from "@/lib/payments/online/store";
import type { Invoice } from "@/lib/invoices/types";

jest.mock("@/db", () => ({ db: {} }));
jest.mock("@/lib/payments/online/store", () => ({ ensureInvoicePayToken: jest.fn(async () => "tok"), getPaymentAccount: jest.fn() }));
const m = store as jest.Mocked<typeof store>;

const env = { STRIPE_SECRET_KEY: "sk_test", STRIPE_CONNECT_WEBHOOK_SECRET: "whsec", BETTER_AUTH_URL: "https://app.invohub.hu/" };
const invoice = {
  id: "inv1",
  status: "unpaid",
  documentType: "invoice",
  currency: "HUF",
  lineItems: [{ id: "l", description: "x", quantity: 1, unitPrice: 1000, vatRate: 27, vatCategory: "normal" }],
} as unknown as Invoice;
const account = { chargesEnabled: true, enabled: true } as Awaited<ReturnType<typeof store.getPaymentAccount>>;

beforeEach(() => {
  jest.clearAllMocks();
  m.getPaymentAccount.mockResolvedValue(account);
});

describe("payLinkForEmail", () => {
  it("returns the pay page URL for a payable invoice of an active issuer", async () => {
    await expect(payLinkForEmail("u1", invoice, env)).resolves.toBe("https://app.invohub.hu/pay?token=tok");
    expect(m.ensureInvoicePayToken).toHaveBeenCalledWith("u1", "inv1", expect.any(String));
  });

  it("returns empty when not configured, not payable, not active, or on error", async () => {
    await expect(payLinkForEmail("u1", invoice, { ...env, STRIPE_CONNECT_WEBHOOK_SECRET: "" })).resolves.toBe("");
    await expect(payLinkForEmail("u1", { ...invoice, status: "paid" }, env)).resolves.toBe("");
    m.getPaymentAccount.mockResolvedValueOnce({ ...account!, enabled: false });
    await expect(payLinkForEmail("u1", invoice, env)).resolves.toBe("");
    m.getPaymentAccount.mockResolvedValueOnce(null);
    await expect(payLinkForEmail("u1", invoice, env)).resolves.toBe("");
    jest.spyOn(console, "error").mockImplementationOnce(() => undefined);
    m.getPaymentAccount.mockRejectedValueOnce(new Error("db"));
    await expect(payLinkForEmail("u1", invoice, env)).resolves.toBe("");
    expect(m.ensureInvoicePayToken).not.toHaveBeenCalled();
  });
});

describe("serverAppBaseUrl", () => {
  it("prefers BETTER_AUTH_URL and falls back to production", () => {
    expect(serverAppBaseUrl({ BETTER_AUTH_URL: "https://x.hu/" })).toBe("https://x.hu");
    expect(serverAppBaseUrl({})).toBe("https://www.invohub.hu");
  });
});
