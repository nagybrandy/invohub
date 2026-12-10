// lib/payments/online/connect.ts
// Stripe Connect onboarding of an issuer's own Stripe account.
//
// The account is created with Standard-account controller settings: the
// issuer has the full Stripe dashboard, pays Stripe's fees itself and Stripe
// carries the payment-loss liability, so InvoHub never touches the money and
// takes no fee. Onboarding (KYC) happens on Stripe's hosted Account Link page.
import type { ConnectStripeLike } from "@/lib/payments/online/stripe";
import { getPaymentAccount, savePaymentAccount, type OnlinePaymentAccountRow } from "@/lib/payments/online/store";

type Obj = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export type OnlinePaymentStatus = {
  configured: boolean;
  connected: boolean;
  /** Stripe accepts card payments on the account right now. */
  chargesEnabled: boolean;
  detailsSubmitted: boolean;
  /** The issuer's own on/off switch for pay links. */
  enabled: boolean;
  /** connected && chargesEnabled && enabled: pay links are offered. */
  active: boolean;
};

export function statusFromAccount(row: OnlinePaymentAccountRow | null, configured: boolean): OnlinePaymentStatus {
  const connected = Boolean(row);
  const chargesEnabled = Boolean(row?.chargesEnabled);
  const enabled = row ? row.enabled : false;
  return {
    configured,
    connected,
    chargesEnabled,
    detailsSubmitted: Boolean(row?.detailsSubmitted),
    enabled,
    active: configured && connected && chargesEnabled && enabled,
  };
}

const flagsFrom = (account: Obj) => ({
  chargesEnabled: account.charges_enabled === true,
  detailsSubmitted: account.details_submitted === true,
});

/**
 * Creates the issuer's connected account on first call (idempotent per user)
 * and returns a fresh Stripe-hosted onboarding URL.
 */
export async function startStripeOnboarding(
  stripe: ConnectStripeLike,
  input: { userId: string; email?: string | null; country?: string | null; baseUrl: string }
): Promise<{ url: string }> {
  let row = await getPaymentAccount(input.userId, "stripe");
  if (!row) {
    const account = await stripe.accounts.create(
      {
        country: (input.country || "HU").toUpperCase(),
        ...(input.email ? { email: input.email } : {}),
        controller: {
          fees: { payer: "account" },
          losses: { payments: "stripe" },
          stripe_dashboard: { type: "full" },
        },
        metadata: { invohubUserId: input.userId },
      },
      { idempotencyKey: `invohub-connect-account-${input.userId}` }
    );
    await savePaymentAccount(input.userId, "stripe", account.id, flagsFrom(account));
    row = await getPaymentAccount(input.userId, "stripe");
    if (!row) throw new Error("Connected account could not be stored.");
  }
  const base = input.baseUrl.replace(/\/+$/, "");
  const link = await stripe.accountLinks.create({
    account: row.externalAccountId,
    refresh_url: `${base}/settings/payments?stripe=refresh`,
    return_url: `${base}/settings/payments?stripe=return`,
    type: "account_onboarding",
  });
  return { url: link.url };
}

/**
 * The stored status; when the account is connected but not yet chargeable it
 * re-reads Stripe (the account.updated webhook may lag behind the redirect).
 */
export async function getOnlinePaymentStatus(
  userId: string,
  options: { configured: boolean; stripe?: ConnectStripeLike | null }
): Promise<OnlinePaymentStatus> {
  let row = await getPaymentAccount(userId, "stripe");
  if (row && !row.chargesEnabled && options.stripe) {
    const account = await options.stripe.accounts.retrieve(row.externalAccountId);
    const flags = flagsFrom(account);
    if (flags.chargesEnabled !== row.chargesEnabled || flags.detailsSubmitted !== row.detailsSubmitted) {
      await savePaymentAccount(userId, "stripe", row.externalAccountId, flags);
      row = { ...row, ...flags };
    }
  }
  return statusFromAccount(row, options.configured);
}

/** The issuer's on/off switch (the connection itself stays). */
export async function setOnlinePaymentEnabled(userId: string, enabled: boolean): Promise<boolean> {
  const row = await getPaymentAccount(userId, "stripe");
  if (!row) return false;
  await savePaymentAccount(userId, "stripe", row.externalAccountId, { enabled });
  return true;
}
