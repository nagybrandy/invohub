// lib/payments/credentials.ts
// Encryption for per-account payment gateway secrets (Stripe/Revolut keys...).
// Separate key from NAV: PAYMENT_CREDENTIALS_KEY (+ _KEY_ID, _PREVIOUS_KEYS).
// Server-only; never log or return the plaintext or the stored value.
import { createSecretBox } from "@/lib/crypto/secret-box";

const box = createSecretBox({
  keyEnv: "PAYMENT_CREDENTIALS_KEY",
  keyIdEnv: "PAYMENT_CREDENTIALS_KEY_ID",
  previousKeysEnv: "PAYMENT_CREDENTIALS_PREVIOUS_KEYS",
  prefix: "pgs1",
});

export const encryptPaymentSecret = box.encrypt;
export const decryptPaymentSecret = box.decrypt;
export const isPaymentCredentialsEncryptionConfigured = box.isConfigured;
export const isEncryptedPaymentSecret = box.isEncrypted;
export const needsPaymentSecretReencryption = box.needsReencryption;
