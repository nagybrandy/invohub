// lib/payments/online/webhook.ts
// Stripe Connect webhook (events from issuers' connected accounts; event.account
// is the acct_ id). Idempotent via the shared stripe_event claim table.
//
// An invoice is only marked paid when ALL of these hold:
// - the Checkout Session is one we created (online_payment row exists),
// - the event comes from the same connected account the session was made on,
// - Stripe reports payment_status "paid",
// - the charged amount and currency equal what we stored.
// Anything else is logged and left for the issuer; nothing is guessed.
import { claimStripeEvent, completeStripeEvent, releaseStripeEvent } from "@/lib/billing/store";
import { encodeNotificationText } from "@/lib/notifications/i18n";
import { createNotificationOnce } from "@/lib/notifications/service";
import { formatCurrency } from "@/lib/invoices/calculations";
import { toStripeAmount } from "@/lib/payments/online/eligibility";
import {
  closePendingOnlinePayment,
  getOnlinePaymentByExternalId,
  settleOnlinePayment,
  updatePaymentAccountByExternalId,
} from "@/lib/payments/online/store";

type Obj = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
export type ConnectEventLike = { id: string; type: string; account?: string | null; created?: number; data: { object: Obj } };
export type ConnectHandleResult = "duplicate" | "ignored" | "processed" | "rejected";

const HANDLED = new Set([
  "account.updated",
  "checkout.session.completed",
  "checkout.session.async_payment_succeeded",
  "checkout.session.async_payment_failed",
  "checkout.session.expired",
]);

export async function handleConnectEvent(event: ConnectEventLike): Promise<ConnectHandleResult> {
  if (!HANDLED.has(event.type)) return "ignored";
  if (!(await claimStripeEvent(event.id, event.type))) return "duplicate";
  try {
    const result = await apply(event);
    await completeStripeEvent(event.id);
    return result;
  } catch (error) {
    try {
      await releaseStripeEvent(event.id);
    } catch {
      /* surface the original error */
    }
    throw error;
  }
}

async function apply(event: ConnectEventLike): Promise<ConnectHandleResult> {
  const obj = event.data.object;
  const account = typeof event.account === "string" ? event.account : null;
  if (!account) return "rejected";

  if (event.type === "account.updated") {
    await updatePaymentAccountByExternalId("stripe", account, {
      chargesEnabled: obj.charges_enabled === true,
      detailsSubmitted: obj.details_submitted === true,
    });
    return "processed";
  }

  const sessionId = typeof obj.id === "string" ? obj.id : null;
  if (!sessionId) return "rejected";
  const payment = await getOnlinePaymentByExternalId("stripe", sessionId);
  if (!payment) return "ignored"; // a checkout the issuer made elsewhere on their own account
  if (payment.externalAccountId !== account) {
    console.warn("[online-payment] session account mismatch", { sessionId });
    return "rejected";
  }

  if (event.type === "checkout.session.expired") {
    await closePendingOnlinePayment("stripe", sessionId, "expired");
    return "processed";
  }
  if (event.type === "checkout.session.async_payment_failed") {
    await closePendingOnlinePayment("stripe", sessionId, "failed");
    return "processed";
  }

  // completed (card: already paid; bank-redirect methods: maybe still "unpaid") / async_payment_succeeded
  if (obj.payment_status !== "paid") return "ignored";
  const expected = toStripeAmount(Number(payment.amount), payment.currency);
  if (obj.amount_total !== expected || String(obj.currency ?? "").toUpperCase() !== payment.currency.toUpperCase()) {
    console.warn("[online-payment] amount/currency mismatch", { sessionId });
    return "rejected";
  }

  const paidAt = typeof event.created === "number" ? new Date(event.created * 1000) : new Date();
  const settled = await settleOnlinePayment(payment, paidAt);
  if (settled === "settled") {
    await createNotificationOnce(payment.userId, {
      type: "system",
      title: encodeNotificationText("notifications.content.onlinePaymentTitle"),
      body: encodeNotificationText("notifications.content.onlinePaymentBody", {
        amount: formatCurrency(Number(payment.amount), payment.currency),
      }),
      href: `/invoices/${payment.invoiceId}`,
      referenceKey: `online-payment:${payment.id}`,
    });
  }
  return "processed";
}
