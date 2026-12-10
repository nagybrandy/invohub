// lib/payments/online/checkout.ts
// Public pay page -> Stripe Checkout on the issuer's connected account
// (Barion: lib/payments/online/barion-checkout.ts).
// The amount is always computed here from the stored invoice (outstanding
// balance); nothing the browser sends can change it.
import { getCompanyByUserId } from "@/lib/companies/service";
import { getInvoiceById } from "@/lib/invoices/service";
import type { Invoice } from "@/lib/invoices/types";
import { onlinePayability, toStripeAmount } from "@/lib/payments/online/eligibility";
import { buildPublicPayView, type PublicPayView } from "@/lib/payments/online/public-view";
import {
  findInvoiceByPayToken,
  findRecentPendingPayment,
  getPaymentAccount,
  insertOnlinePayment,
  type OnlineProvider,
} from "@/lib/payments/online/store";
import { isBarionConfigured, isBarionCurrency } from "@/lib/payments/online/barion";
import type { ConnectStripeLike } from "@/lib/payments/online/stripe";
import { buildPayPageUrl, isWellFormedPayToken } from "@/lib/payments/online/token";

/** Stripe's minimum Checkout lifetime; an open session younger than REUSE_WINDOW_MS is handed out again. */
const SESSION_TTL_S = 30 * 60;
const REUSE_WINDOW_MS = 25 * 60 * 1000;

type AccountRow = NonNullable<Awaited<ReturnType<typeof getPaymentAccount>>>;
export type Loaded = {
  userId: string;
  invoice: Invoice;
  sellerName: string;
  accountId: string | null;
  barion: AccountRow | null;
  /** Providers that can take this invoice's payment right now. */
  providers: OnlineProvider[];
};

export async function loadByToken(token: string, configured: boolean): Promise<Loaded | null> {
  if (!isWellFormedPayToken(token)) return null;
  const ref = await findInvoiceByPayToken(token);
  if (!ref) return null;
  const invoice = await getInvoiceById(ref.userId, ref.id);
  if (!invoice) return null;
  const [company, stripeRow, barionRow] = await Promise.all([
    getCompanyByUserId(ref.userId),
    getPaymentAccount(ref.userId, "stripe"),
    getPaymentAccount(ref.userId, "barion"),
  ]);
  const providers: OnlineProvider[] = [];
  if (configured && stripeRow?.chargesEnabled && stripeRow.enabled) providers.push("stripe");
  if (isBarionConfigured() && barionRow?.enabled && barionRow.secret && isBarionCurrency(invoice.currency || "HUF")) providers.push("barion");
  return {
    userId: ref.userId,
    invoice,
    sellerName: company?.name ?? "",
    accountId: stripeRow?.externalAccountId ?? null,
    barion: barionRow ?? null,
    providers,
  };
}

export async function getPublicPayView(token: string, configured: boolean): Promise<PublicPayView | null> {
  const loaded = await loadByToken(token, configured);
  return loaded ? buildPublicPayView(loaded.invoice, loaded.sellerName, loaded.providers) : null;
}

export type StartCheckoutResult =
  | { ok: true; url: string }
  | { ok: false; status: 404 | 409; code: "notFound" | "notPayable" };

export async function startInvoiceCheckout(
  stripe: ConnectStripeLike,
  input: { token: string; baseUrl: string; configured: boolean; now?: Date }
): Promise<StartCheckoutResult> {
  const now = input.now ?? new Date();
  const loaded = await loadByToken(input.token, input.configured);
  if (!loaded) return { ok: false, status: 404, code: "notFound" };
  const pay = onlinePayability(loaded.invoice);
  if (!pay.ok || !loaded.providers.includes("stripe") || !loaded.accountId) return { ok: false, status: 409, code: "notPayable" };
  const { invoice, accountId } = loaded;

  // Re-use a still-open checkout for the same amount (double click, back button).
  const recent = await findRecentPendingPayment(invoice.id, new Date(now.getTime() - REUSE_WINDOW_MS), "stripe");
  if (recent && recent.externalAccountId === accountId && Number(recent.amount) === pay.amount && recent.currency === pay.currency) {
    const existing = await stripe.checkout.sessions.retrieve(recent.externalId, {}, { stripeAccount: accountId });
    if (existing?.status === "open" && typeof existing.url === "string") return { ok: true, url: existing.url };
  }

  const payUrl = buildPayPageUrl(input.baseUrl, input.token);
  const name = invoice.invoiceNumber || invoice.id;
  const metadata = { invohubInvoiceId: invoice.id, invohubUserId: loaded.userId };
  const amountMinor = toStripeAmount(pay.amount, pay.currency);
  const session = await stripe.checkout.sessions.create(
    {
      mode: "payment",
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: pay.currency.toLowerCase(),
            unit_amount: amountMinor,
            product_data: { name: loaded.sellerName ? `${loaded.sellerName} – ${name}` : name },
          },
        },
      ],
      success_url: `${payUrl}&result=success`,
      cancel_url: payUrl,
      expires_at: Math.floor(now.getTime() / 1000) + SESSION_TTL_S,
      client_reference_id: invoice.id,
      metadata,
      payment_intent_data: { description: name, metadata },
      locale: invoice.language === "hu" || !invoice.language ? "hu" : "auto",
    },
    {
      stripeAccount: accountId,
      // Same invoice + amount within the same 30-minute slot -> same session.
      idempotencyKey: `invohub-pay-${invoice.id}-${amountMinor}-${Math.floor(now.getTime() / (SESSION_TTL_S * 1000))}`,
    }
  );
  if (typeof session.url !== "string") throw new Error("Stripe returned no checkout URL.");
  // No-op when the idempotency key handed back a session we already stored.
  await insertOnlinePayment({
    userId: loaded.userId,
    invoiceId: invoice.id,
    provider: "stripe",
    externalAccountId: accountId,
    externalId: session.id,
    amount: String(pay.amount),
    currency: pay.currency,
  });
  return { ok: true, url: session.url };
}
