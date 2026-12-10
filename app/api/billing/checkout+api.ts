// app/api/billing/checkout+api.ts
// POST { plan, interval } -> Stripe Checkout Session (mode subscription) url.
// Owner/admin only. Stripe TEST mode until the owner switches keys.
import { jsonResponse, requireSession, unauthorizedResponse } from "@/lib/api/session";
import { getStripePriceId, isBillingInterval, isPaidPlanId } from "@/lib/billing/plans";
import { appBaseUrl, canChangeBilling, forbiddenResponse } from "@/lib/billing/route-helpers";
import { stripeOrResponse, isWebhookConfigured, notConfiguredResponse } from "@/lib/billing/stripe-client";
import { getSubscriptionByUser, saveSubscription } from "@/lib/billing/store";

// A subscription that still exists at Stripe (incl. dunning): changes go through the portal.
const LIVE_STATUSES = new Set(["active", "trialing", "past_due", "unpaid"]);

// Stripe-side states that mean "a subscription is (about to be) running".
const STRIPE_LIVE_STATUSES = new Set(["active", "trialing", "past_due", "unpaid", "incomplete"]);
const IDEMPOTENCY_BUCKET_MS = 5 * 60 * 1000;

const alreadySubscribed = () =>
  jsonResponse(
    { error: "This account already has a subscription. Change it in the billing portal.", code: "alreadySubscribed", portalEndpoint: "/api/billing/portal" },
    409
  );

export async function POST(request: Request) {
  // No webhook secret = the paid plan would never be recorded after payment: fail closed.
  if (!isWebhookConfigured()) return notConfiguredResponse();

  const session = await requireSession(request);
  if (!session) return unauthorizedResponse();
  if (!canChangeBilling(session)) return forbiddenResponse();

  let body: { plan?: unknown; interval?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return jsonResponse({ error: "Invalid JSON body." }, 400);
  }
  const { plan, interval } = body;
  if (!isPaidPlanId(plan) || !isBillingInterval(interval)) {
    return jsonResponse({ error: "plan must be alap, pro or uzlet and interval monthly or yearly.", code: "invalidPlan" }, 400);
  }
  const price = getStripePriceId(plan, interval);
  if (!price) return notConfiguredResponse();

  const base = appBaseUrl(request);
  if (!base) return notConfiguredResponse(); // production without an app URL: fail closed

  const userId = session.user.id;
  const got = stripeOrResponse();
  if ("response" in got) return got.response;
  const stripe = got.stripe;

  // Reuse the account's Stripe customer so card, invoices and portal stay in one place.
  const existing = await getSubscriptionByUser(userId);
  // One live subscription per account: change plans in the Customer Portal.
  if (existing && LIVE_STATUSES.has(existing.status)) return alreadySubscribed();
  let customerId = existing?.stripeCustomerId;
  if (!customerId) {
    const customer = await stripe.customers.create({ email: session.user.email, name: session.user.name, metadata: { userId } });
    customerId = customer.id;
    await saveSubscription(userId, customerId, {});
  }

  const metadata = { userId, plan, interval };

  if (existing?.stripeCustomerId) {
    // Our DB row is filled by the webhook, which can lag behind a just-completed
    // checkout: ask Stripe itself whether this customer already has a live subscription.
    const subs = await stripe.subscriptions.list({ customer: customerId, status: "all", limit: 20 });
    if (subs.data.some((s) => STRIPE_LIVE_STATUSES.has(s.status))) return alreadySubscribed();

    // One open Checkout per account: reuse the one for this very choice, expire the others,
    // so two tabs can never both complete.
    const open = await stripe.checkout.sessions.list({ customer: customerId, status: "open", limit: 10 });
    const same = open.data.find((s) => s.url && s.metadata?.plan === plan && s.metadata?.interval === interval);
    if (same) return jsonResponse({ url: same.url });
    for (const s of open.data) await stripe.checkout.sessions.expire(s.id);
  }

  const bucket = Math.floor(Date.now() / IDEMPOTENCY_BUCKET_MS);
  const checkout = await stripe.checkout.sessions.create({
    mode: "subscription",
    customer: customerId,
    client_reference_id: userId,
    line_items: [{ price, quantity: 1 }],
    metadata,
    subscription_data: { metadata },
    success_url: `${base}/settings/subscription?billing=success`,
    cancel_url: `${base}/settings/subscription?billing=cancelled`,
  }, { idempotencyKey: `checkout:${userId}:${price}:${bucket}` });
  return jsonResponse({ url: checkout.url });
}
