// lib/payments/online/token.ts
// Public pay-page tokens: 32 random bytes, base64url (43 chars). The token is
// the only thing that grants access to an invoice's public pay page.
import { randomBytes } from "crypto";

export function createPayToken(): string {
  return randomBytes(32).toString("base64url");
}

export function isWellFormedPayToken(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{43}$/.test(value);
}

/** The customer-facing URL of an invoice's pay page. */
export function buildPayPageUrl(baseUrl: string, token: string): string {
  return `${baseUrl.replace(/\/+$/, "")}/pay?token=${encodeURIComponent(token)}`;
}
