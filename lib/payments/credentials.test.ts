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
    expect(() => encryptPaymentSecret("x")).toThrow();
  });

  it("round-trips and fails with a different key", () => {
    process.env.PAYMENT_CREDENTIALS_KEY = randomBytes(32).toString("base64");
    const stored = encryptPaymentSecret("rk_test_123");
    expect(stored.startsWith("pgs1:k1:")).toBe(true);
    expect(decryptPaymentSecret(stored)).toBe("rk_test_123");
    process.env.PAYMENT_CREDENTIALS_KEY = randomBytes(32).toString("base64");
    expect(() => decryptPaymentSecret(stored)).toThrow();
  });
});
