// app/api/billing/checkout+api.ts
// POST { plan, interval } -> Stripe Checkout Session (mode subscription) url.
// Owner/admin only. Stripe TEST mode until the owner switches keys.
import { jsonResponse, requireSession, unauthorizedResponse } from "@/lib/api/session";
import { getStripePriceId, isBillingInterval, isPaidPlanId } from "@/lib/billing/plans";
import { appBaseUrl, canChangeBilling, forbiddenResponse } from "@/lib/billing/route-helpers";
import { getStripe, isBillingConfigured, notConfiguredResponse } from "@/lib/billing/stripe-client";
import { getSubscriptionByUser, saveSubscription } from "@/lib/billing/store";

export async function POST(request: Request) {
  if (!isBillingConfigured()) return notConfiguredResponse();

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

  const userId = session.user.id;
  const stripe = getStripe();

  // Reuse the account's Stripe customer so card, invoices and portal stay in one place.
  let customerId = (await getSubscriptionByUser(userId))?.stripeCustomerId;
  if (!customerId) {
    const customer = await stripe.customers.create({ email: session.user.email, name: session.user.name, metadata: { userId } });
    customerId = customer.id;
    await saveSubscription(userId, customerId, {});
  }

  const base = appBaseUrl(request);
  const metadata = { userId, plan, interval };
  const checkout = await stripe.checkout.sessions.create({
    mode: "subscription",
    customer: customerId,
    client_reference_id: userId,
    line_items: [{ price, quantity: 1 }],
    metadata,
    subscription_data: { metadata },
    success_url: `${base}/?billing=success`,
    cancel_url: `${base}/?billing=cancelled`,
  });
  return jsonResponse({ url: checkout.url });
}
