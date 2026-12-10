// lib/payments/online/barion-checkout.ts
// Public pay page -> Barion Smart Gateway on the issuer's own Barion shop,
// and the verification that marks the invoice paid.
//
// Marking paid NEVER trusts the callback or the redirect: both only trigger
// verifyBarionPayment, which re-reads the payment from Barion with the
// issuer's POSKey and settles only on Status "Succeeded" with the expected
// total and currency.
import { createId } from "@/lib/id";
import { encodeNotificationText } from "@/lib/notifications/i18n";
import { createNotificationOnce } from "@/lib/notifications/service";
import { formatCurrency } from "@/lib/invoices/calculations";
import {
  barionAmount,
  getBarionPaymentState,
  openBarionPosKey,
  startBarionPayment,
  type FetchLike,
} from "@/lib/payments/online/barion";
import { loadByToken } from "@/lib/payments/online/checkout";
import { onlinePayability } from "@/lib/payments/online/eligibility";
import {
  closePendingOnlinePayment,
  getOnlinePaymentByExternalId,
  getPaymentAccount,
  insertOnlinePayment,
  listPendingPayments,
  settleOnlinePayment,
} from "@/lib/payments/online/store";
import { buildPayPageUrl } from "@/lib/payments/online/token";

type Env = Record<string, string | undefined>;
type FetchOpt = { fetch?: FetchLike; env?: Env };

export type StartBarionResult =
  | { ok: true; url: string }
  | { ok: false; status: 404 | 409; code: "notFound" | "notPayable" };

export async function startBarionCheckout(
  input: { token: string; baseUrl: string; configured: boolean },
  options: FetchOpt = {}
): Promise<StartBarionResult> {
  const loaded = await loadByToken(input.token, input.configured);
  if (!loaded) return { ok: false, status: 404, code: "notFound" };
  const pay = onlinePayability(loaded.invoice);
  const account = loaded.barion;
  if (!pay.ok || !loaded.providers.includes("barion") || !account?.secret) return { ok: false, status: 409, code: "notPayable" };

  const posKey = openBarionPosKey(account.secret, loaded.userId);
  const id = createId();
  const base = input.baseUrl.replace(/\/+$/, "");
  const name = loaded.invoice.invoiceNumber || loaded.invoice.id;
  const started = await startBarionPayment(
    {
      posKey,
      payee: account.externalAccountId,
      paymentRequestId: id,
      amount: pay.amount,
      currency: pay.currency,
      invoiceNumber: name,
      itemName: loaded.sellerName ? `${loaded.sellerName} – ${name}` : name,
      locale: loaded.invoice.language === "hu" || !loaded.invoice.language ? "hu" : "en",
      redirectUrl: `${buildPayPageUrl(base, input.token)}&result=barion`,
      callbackUrl: `${base}/api/pay/barion-callback`,
    },
    options
  );
  await insertOnlinePayment({
    id,
    userId: loaded.userId,
    invoiceId: loaded.invoice.id,
    provider: "barion",
    externalAccountId: account.externalAccountId,
    externalId: started.paymentId,
    // The invoice's outstanding amount; Barion is charged barionAmount() of it.
    amount: String(pay.amount),
    currency: pay.currency,
  });
  return { ok: true, url: started.gatewayUrl };
}

export type BarionVerifyResult = "settled" | "alreadySettled" | "pending" | "closed" | "unknown" | "mismatch";

const CLOSED = new Set(["Canceled", "Expired", "Failed"]);

/** Re-reads a Barion payment with the issuer's POSKey and settles it when it really succeeded. */
export async function verifyBarionPayment(paymentId: string, options: FetchOpt = {}): Promise<BarionVerifyResult> {
  const payment = await getOnlinePaymentByExternalId("barion", paymentId);
  if (!payment) return "unknown";
  if (payment.status === "paid") return "alreadySettled";
  const account = await getPaymentAccount(payment.userId, "barion");
  if (!account?.secret) return "unknown";
  const state = await getBarionPaymentState(openBarionPosKey(account.secret, payment.userId), paymentId, options);

  if (CLOSED.has(state.status)) {
    await closePendingOnlinePayment("barion", paymentId, state.status === "Failed" ? "failed" : "expired");
    return "closed";
  }
  if (state.status !== "Succeeded") return "pending";
  const expected = barionAmount(Number(payment.amount), payment.currency);
  if (state.total !== expected || (state.currency ?? "").toUpperCase() !== payment.currency.toUpperCase()) {
    console.warn("[online-payment] barion amount/currency mismatch", { paymentId });
    return "mismatch";
  }
  const paidAt = state.completedAt ? new Date(state.completedAt) : new Date();
  const settled = await settleOnlinePayment(payment, Number.isNaN(paidAt.getTime()) ? new Date() : paidAt);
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
    return "settled";
  }
  return settled === "alreadySettled" ? "alreadySettled" : "unknown";
}

/** Back from the Barion gateway: check this invoice's recent pending Barion payments. */
export async function syncReturnedBarionPayments(token: string, configured: boolean, options: FetchOpt = {}): Promise<void> {
  const loaded = await loadByToken(token, configured);
  if (!loaded) return;
  const pending = await listPendingPayments(loaded.invoice.id, "barion", new Date(Date.now() - 2 * 60 * 60 * 1000));
  for (const p of pending) {
    try {
      await verifyBarionPayment(p.externalId, options);
    } catch (error) {
      console.error("[syncReturnedBarionPayments]", error);
    }
  }
}
