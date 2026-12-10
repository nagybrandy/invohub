import { barionStatusFromAccount, saveBarionAccount, setBarionEnabled } from "@/lib/payments/online/barion-account";
import * as store from "@/lib/payments/online/store";
import * as barion from "@/lib/payments/online/barion";

jest.mock("@/db", () => ({ db: {} }));
jest.mock("@/lib/payments/online/store", () => ({ getPaymentAccount: jest.fn(), savePaymentAccount: jest.fn(async () => undefined), deletePaymentAccount: jest.fn() }));
jest.mock("@/lib/payments/online/barion", () => ({
  ...jest.requireActual("@/lib/payments/online/barion"),
  isBarionConfigured: jest.fn(() => true),
  sealBarionPosKey: jest.fn(() => "pgs2:k1:sealed"),
}));
const m = store as jest.Mocked<typeof store>;
const POS = "0123456789abcdef0123456789abcdef";
const NOW = new Date();
const row = { id: "b", userId: "u1", provider: "barion", externalAccountId: "shop@example.hu", secret: "pgs2:k1:sealed", chargesEnabled: true, detailsSubmitted: true, enabled: true, createdAt: NOW, updatedAt: NOW };

beforeEach(() => jest.clearAllMocks());

describe("saveBarionAccount", () => {
  it("stores the payee and only the sealed POSKey", async () => {
    await expect(saveBarionAccount("u1", { posKey: POS, payee: "Shop@Example.hu" })).resolves.toEqual({ ok: true });
    expect(barion.sealBarionPosKey).toHaveBeenCalledWith(POS, "u1");
    expect(m.savePaymentAccount).toHaveBeenCalledWith("u1", "barion", "shop@example.hu", expect.objectContaining({ secret: "pgs2:k1:sealed", enabled: true }));
    expect(JSON.stringify(m.savePaymentAccount.mock.calls)).not.toContain(POS);
  });

  it("rejects bad input and refuses when encryption is not configured", async () => {
    await expect(saveBarionAccount("u1", { posKey: "x", payee: "a@b.hu" })).resolves.toEqual({ ok: false, code: "invalid", field: "posKey" });
    (barion.isBarionConfigured as jest.Mock).mockReturnValueOnce(false);
    await expect(saveBarionAccount("u1", { posKey: POS, payee: "a@b.hu" })).resolves.toEqual({ ok: false, code: "notConfigured" });
    expect(m.savePaymentAccount).not.toHaveBeenCalled();
  });
});

describe("barion status", () => {
  it("never exposes the secret and is active only when connected and on", () => {
    expect(barionStatusFromAccount(row, true)).toEqual({ configured: true, connected: true, enabled: true, payee: "shop@example.hu", active: true });
    expect(barionStatusFromAccount(null, true)).toEqual({ configured: true, connected: false, enabled: false, payee: null, active: false });
    expect(barionStatusFromAccount({ ...row, enabled: false }, true).active).toBe(false);
  });

  it("setBarionEnabled needs a connection", async () => {
    m.getPaymentAccount.mockResolvedValueOnce(null);
    await expect(setBarionEnabled("u1", false)).resolves.toBe(false);
    m.getPaymentAccount.mockResolvedValueOnce(row);
    await expect(setBarionEnabled("u1", false)).resolves.toBe(true);
    expect(m.savePaymentAccount).toHaveBeenCalledWith("u1", "barion", "shop@example.hu", { enabled: false });
  });
});
