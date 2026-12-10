// lib/payments/online/stripe.ts
// The slice of the Stripe SDK that online invoice payment (Stripe Connect)
// uses. Same STRIPE_SECRET_KEY as subscription billing (the platform key);
// every per-invoice call runs ON the issuer's connected account via the
// `stripeAccount` request option (a direct charge: the issuer is the merchant
// of record, pays the Stripe fee, and receives the money; InvoHub takes no
// fee and never holds the funds). Tests mock this module.
import { getStripe } from "@/lib/billing/stripe-client";

type Env = Record<string, string | undefined>;
type Obj = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
type RequestOptions = { stripeAccount?: string; idempotencyKey?: string };

export type ConnectStripeLike = {
  accounts: {
    create(params: Record<string, unknown>, options?: RequestOptions): Promise<Obj>;
    retrieve(id: string): Promise<Obj>;
    createLoginLink?(id: string): Promise<{ url: string }>;
  };
  accountLinks: { create(params: Record<string, unknown>): Promise<{ url: string }> };
  checkout: {
    sessions: {
      create(params: Record<string, unknown>, options?: RequestOptions): Promise<Obj>;
      retrieve(id: string, params?: Record<string, unknown>, options?: RequestOptions): Promise<Obj>;
    };
  };
  webhooks: { constructEvent(payload: string, signature: string, secret: string): unknown };
};

/** Online payment needs the platform key AND the Connect webhook secret (without it nothing gets marked paid). */
export const isOnlinePaymentConfigured = (env: Env = process.env): boolean =>
  Boolean(env.STRIPE_SECRET_KEY?.trim()) && Boolean(env.STRIPE_CONNECT_WEBHOOK_SECRET?.trim());

export function getConnectStripe(env: Env = process.env): ConnectStripeLike {
  return getStripe(env) as unknown as ConnectStripeLike;
}

export function onlinePaymentNotConfiguredResponse(): Response {
  return Response.json(
    { error: "Online payment is not configured.", code: "onlinePaymentNotConfigured" },
    { status: 503 }
  );
}
