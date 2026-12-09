// app/api/stripe/webhook+api.ts
// Stripe webhook. No session: authenticity comes from the signature, verified
// against the RAW request body with STRIPE_WEBHOOK_SECRET. Idempotent via
// stripe_event (lib/billing/webhook.ts).
import { handleStripeEvent, type StripeEventLike } from "@/lib/billing/webhook";
import { stripeOrResponse, isWebhookConfigured, notConfiguredResponse } from "@/lib/billing/stripe-client";

export async function POST(request: Request) {
  if (!isWebhookConfigured()) return notConfiguredResponse();

  const signature = request.headers.get("stripe-signature");
  if (!signature) return Response.json({ error: "Missing Stripe signature.", code: "invalidSignature" }, { status: 400 });

  const got = stripeOrResponse();
  if ("response" in got) return got.response;
  const raw = await request.text(); // must stay byte-exact for the signature check

  let event: StripeEventLike;
  try {
    event = got.stripe.webhooks.constructEvent(raw, signature, process.env.STRIPE_WEBHOOK_SECRET as string) as StripeEventLike;
  } catch {
    return Response.json({ error: "Invalid Stripe signature.", code: "invalidSignature" }, { status: 400 });
  }

  try {
    const result = await handleStripeEvent(event);
    return Response.json({ received: true, result });
  } catch (error) {
    console.error("[POST /api/stripe/webhook]", event.type, error);
    // 500 makes Stripe retry; the event claim was released by the handler.
    return Response.json({ error: "Webhook handling failed." }, { status: 500 });
  }
}
