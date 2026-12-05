// app/api/billing/portal+api.ts
// POST -> Stripe Customer Portal session url (card change, cancel, plan switch).
// Owner/admin only.
import { jsonResponse, requireSession, unauthorizedResponse } from "@/lib/api/session";
import { appBaseUrl, canChangeBilling, forbiddenResponse } from "@/lib/billing/route-helpers";
import { stripeOrResponse, isBillingConfigured, notConfiguredResponse } from "@/lib/billing/stripe-client";
import { getSubscriptionByUser } from "@/lib/billing/store";

export async function POST(request: Request) {
  if (!isBillingConfigured()) return notConfiguredResponse();

  const session = await requireSession(request);
  if (!session) return unauthorizedResponse();
  if (!canChangeBilling(session)) return forbiddenResponse();

  const sub = await getSubscriptionByUser(session.user.id);
  if (!sub?.stripeCustomerId) {
    return jsonResponse({ error: "This account has no subscription yet.", code: "noSubscription" }, 404);
  }

  const base = appBaseUrl(request);
  if (!base) return notConfiguredResponse();

  const got = stripeOrResponse();
  if ("response" in got) return got.response;
  const portal = await got.stripe.billingPortal.sessions.create({
    customer: sub.stripeCustomerId,
    return_url: `${base}/settings/subscription?billing=portal`,
  });
  return jsonResponse({ url: portal.url });
}
