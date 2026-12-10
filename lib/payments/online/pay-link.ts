// lib/payments/online/pay-link.ts
// The "Pay online" URL that goes into invoice e-mails and reminders: only
// when the issuer's online payment is active AND the invoice can be paid
// online now. Otherwise "" (the e-mail renderer then drops the pay-link line).
import type { Invoice } from "@/lib/invoices/types";
import { isBarionConfigured, isBarionCurrency } from "@/lib/payments/online/barion";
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

/** Can at least one provider take a card payment for this issuer in `currency` right now? */
export async function hasActiveOnlineProvider(userId: string, currency: string, env: Env = process.env): Promise<boolean> {
  const [stripe, barion] = await Promise.all([getPaymentAccount(userId, "stripe"), getPaymentAccount(userId, "barion")]);
  if (isOnlinePaymentConfigured(env) && stripe?.chargesEnabled && stripe.enabled) return true;
  return Boolean(isBarionConfigured() && barion?.secret && barion.enabled && isBarionCurrency(currency));
}

export async function payLinkForEmail(
  userId: string,
  invoice: Invoice,
  env: Env = process.env
): Promise<string> {
  try {
    if (!onlinePayability(invoice).ok) return "";
    if (!(await hasActiveOnlineProvider(userId, invoice.currency || "HUF", env))) return "";
    const token = await ensureInvoicePayToken(userId, invoice.id, createPayToken());
    return token ? buildPayPageUrl(serverAppBaseUrl(env), token) : "";
  } catch (error) {
    // A pay link is a convenience: never block the invoice e-mail over it.
    console.error("[payLinkForEmail]", error);
    return "";
  }
}
