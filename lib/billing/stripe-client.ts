// lib/billing/stripe-client.ts
// Thin seam over the official `stripe` SDK. Keys come from process.env ONLY
// (STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET); never written to the repo. Use
// Stripe TEST-mode keys in development. Tests mock this module.

type Env = Record<string, string | undefined>;

/** The slice of the Stripe SDK the billing routes use. */
export type StripeLike = {
  customers: { create(params: Record<string, unknown>): Promise<{ id: string }> };
  checkout: { sessions: { create(params: Record<string, unknown>): Promise<{ url: string | null }> } };
  billingPortal: { sessions: { create(params: Record<string, unknown>): Promise<{ url: string }> } };
  webhooks: { constructEvent(payload: string, signature: string, secret: string): unknown };
};

export const isBillingConfigured = (env: Env = process.env): boolean => Boolean(env.STRIPE_SECRET_KEY?.trim());
export const isWebhookConfigured = (env: Env = process.env): boolean => isBillingConfigured(env) && Boolean(env.STRIPE_WEBHOOK_SECRET?.trim());

let cached: StripeLike | null = null;

export function getStripe(env: Env = process.env): StripeLike {
  const key = env.STRIPE_SECRET_KEY?.trim();
  if (!key) throw new Error("STRIPE_SECRET_KEY is not set");
  if (!cached) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const StripeSdk = require("stripe");
    const Ctor = StripeSdk.default ?? StripeSdk;
    cached = new Ctor(key) as StripeLike;
  }
  return cached;
}

export function notConfiguredResponse(): Response {
  return Response.json({ error: "Billing is not configured.", code: "billingNotConfigured" }, { status: 503 });
}
