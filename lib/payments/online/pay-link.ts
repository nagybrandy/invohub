// lib/payments/online/pay-link.ts
// The "Pay online" URL that goes into invoice e-mails and reminders: only
// when the issuer's online payment is active AND the invoice can be paid
// online now. Otherwise "" (the e-mail renderer then drops the pay-link line).
import type { Invoice } from "@/lib/invoices/types";
import { onlinePayability } from "@/lib/payments/online/eligibility";
import { ensureInvoicePayToken, getPaymentAccount } from "@/lib/payments/online/store";
import { isOnlinePaymentConfigured } from "@/lib/payments/online/stripe";
import { buildPayPageUrl, createPayToken } from "@/lib/payments/online/token";

type Env = Record<string, string | undefined>;

/** Same canonical host as lib/billing/route-helpers (not imported: that module pulls in auth). */
const PRODUCTION_APP_URL = "https://www.invohub.hu";

/** Absolute app URL for links sent outside a request (e-mails, cron). */
export function serverAppBaseUrl(env: Env = process.env): string {
  const configured = env.BETTER_AUTH_URL?.trim() || env.EXPO_PUBLIC_AUTH_BASE_URL?.trim();
  return (configured || PRODUCTION_APP_URL).replace(/\/+$/, "");
}

export async function payLinkForEmail(
  userId: string,
  invoice: Invoice,
  env: Env = process.env
): Promise<string> {
  try {
    if (!isOnlinePaymentConfigured(env)) return "";
    if (!onlinePayability(invoice).ok) return "";
    const account = await getPaymentAccount(userId, "stripe");
    if (!account?.chargesEnabled || !account.enabled) return "";
    const token = await ensureInvoicePayToken(userId, invoice.id, createPayToken());
    return token ? buildPayPageUrl(serverAppBaseUrl(env), token) : "";
  } catch (error) {
    // A pay link is a convenience: never block the invoice e-mail over it.
    console.error("[payLinkForEmail]", error);
    return "";
  }
}
