// lib/payments/credentials.ts
// Encryption for per-account payment gateway secrets (Stripe/Revolut keys...).
// Separate key from NAV: PAYMENT_CREDENTIALS_KEY (+ _KEY_ID, _PREVIOUS_KEYS).
// Server-only; never log or return the plaintext or the stored value.
import { createSecretBox } from "@/lib/crypto/secret-box";

const box = createSecretBox({
  keyEnv: "PAYMENT_CREDENTIALS_KEY",
  keyIdEnv: "PAYMENT_CREDENTIALS_KEY_ID",
  previousKeysEnv: "PAYMENT_CREDENTIALS_PREVIOUS_KEYS",
  prefix: "pgs2",
});

/** AAD context binding a secret to its row: payment_gateway:<companyId>:<provider>. */
export function paymentSecretContext(companyId: string, provider: string): string {
  return `payment_gateway:${companyId}:${provider}`;
}

export const encryptPaymentSecret = (plainText: string, companyId: string, provider: string) =>
  box.encrypt(plainText, paymentSecretContext(companyId, provider));
export const decryptPaymentSecret = (stored: string, companyId: string, provider: string) =>
  box.decrypt(stored, paymentSecretContext(companyId, provider));
export const isPaymentCredentialsEncryptionConfigured = box.isConfigured;
export const isEncryptedPaymentSecret = box.isEncrypted;
export const needsPaymentSecretReencryption = box.needsReencryption;
