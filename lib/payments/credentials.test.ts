import { randomBytes } from "crypto";
import { decryptPaymentSecret, encryptPaymentSecret, isPaymentCredentialsEncryptionConfigured } from "./credentials";

describe("payment credentials", () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });

  it("uses PAYMENT_CREDENTIALS_KEY, not the NAV key", () => {
    process.env.NAV_CREDENTIALS_KEY = randomBytes(32).toString("base64");
    delete process.env.PAYMENT_CREDENTIALS_KEY;
    expect(isPaymentCredentialsEncryptionConfigured()).toBe(false);
    expect(() => encryptPaymentSecret("x", "c1", "stripe")).toThrow();
  });

  it("round-trips and fails with a different key", () => {
    process.env.PAYMENT_CREDENTIALS_KEY = randomBytes(32).toString("base64");
    const stored = encryptPaymentSecret("rk_test_123", "c1", "stripe");
    expect(stored.startsWith("pgs2:k1:")).toBe(true);
    expect(decryptPaymentSecret(stored, "c1", "stripe")).toBe("rk_test_123");
    process.env.PAYMENT_CREDENTIALS_KEY = randomBytes(32).toString("base64");
    expect(() => decryptPaymentSecret(stored, "c1", "stripe")).toThrow();
  });

  it("is bound to company and provider (AAD)", () => {
    process.env.PAYMENT_CREDENTIALS_KEY = randomBytes(32).toString("base64");
    const stored = encryptPaymentSecret("rk_test_123", "c1", "stripe");
    expect(() => decryptPaymentSecret(stored, "c2", "stripe")).toThrow();
    expect(() => decryptPaymentSecret(stored, "c1", "revolut")).toThrow();
  });
});
