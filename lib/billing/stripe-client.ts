// lib/billing/stripe-client.ts
// Thin seam over the official `stripe` SDK. Keys come from process.env ONLY
// (STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET); never written to the repo. Use
// Stripe TEST-mode keys in development. Tests mock this module.

type Env = Record<string, string | undefined>;

/** The slice of the Stripe SDK the billing routes use. */
export type StripeLike = {
  customers: { create(params: Record<string, unknown>): Promise<{ id: string }> };
  checkout: {
    sessions: {
      create(params: Record<string, unknown>, options?: { idempotencyKey?: string }): Promise<{ url: string | null }>;
      list(params: Record<string, unknown>): Promise<{ data: Array<{ id: string; url: string | null; metadata?: Record<string, string> | null }> }>;
      expire(id: string): Promise<unknown>;
    };
  };
  billingPortal: { sessions: { create(params: Record<string, unknown>): Promise<{ url: string }> } };
  subscriptions: {
    retrieve(id: string): Promise<Record<string, any>>; // eslint-disable-line @typescript-eslint/no-explicit-any
    list(params: Record<string, unknown>): Promise<{ data: Array<{ id: string; status: string }> }>;
  }; // eslint-disable-line @typescript-eslint/no-explicit-any
  invoices?: { retrieve(id: string): Promise<Record<string, any>> }; // eslint-disable-line @typescript-eslint/no-explicit-any
  webhooks: { constructEvent(payload: string, signature: string, secret: string): unknown };
};

export const isBillingConfigured = (env: Env = process.env): boolean => Boolean(env.STRIPE_SECRET_KEY?.trim());
export const isWebhookConfigured = (env: Env = process.env): boolean => isBillingConfigured(env) && Boolean(env.STRIPE_WEBHOOK_SECRET?.trim());

/** Stripe is unusable here (no key, or the SDK cannot load): routes answer 503 billingNotConfigured. */
export class BillingNotConfiguredError extends Error {
  readonly code = "billingNotConfigured" as const;
  constructor(message = "Billing is not configured.") {
    super(message);
    this.name = "BillingNotConfiguredError";
  }
}
export const isBillingNotConfiguredError = (e: unknown): boolean => (e as { code?: string } | null)?.code === "billingNotConfigured";

let cached: StripeLike | null = null;

export function getStripe(env: Env = process.env): StripeLike {
  const key = env.STRIPE_SECRET_KEY?.trim();
  if (!key) throw new BillingNotConfiguredError("STRIPE_SECRET_KEY is not set");
  if (!cached) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const StripeSdk = require("stripe");
      const Ctor = StripeSdk.default ?? StripeSdk;
      cached = new Ctor(key) as StripeLike;
    } catch {
      throw new BillingNotConfiguredError("The stripe module could not be loaded.");
    }
  }
  return cached;
}

/** getStripe() or the 503 response to return. */
export function stripeOrResponse(): { stripe: StripeLike } | { response: Response } {
  try {
    return { stripe: getStripe() };
  } catch (e) {
    if (isBillingNotConfiguredError(e)) return { response: notConfiguredResponse() };
    throw e;
  }
}

export function notConfiguredResponse(): Response {
  return Response.json({ error: "Billing is not configured.", code: "billingNotConfigured" }, { status: 503 });
}
