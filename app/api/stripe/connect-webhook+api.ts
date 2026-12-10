// app/api/stripe/connect-webhook+api.ts
// Stripe Connect webhook: events from issuers' connected accounts (a separate
// "Connected accounts" destination in Stripe with its own signing secret,
// STRIPE_CONNECT_WEBHOOK_SECRET). Signature checked on the RAW body.
import { getConnectStripe, isOnlinePaymentConfigured, onlinePaymentNotConfiguredResponse } from "@/lib/payments/online/stripe";
import { handleConnectEvent, type ConnectEventLike } from "@/lib/payments/online/webhook";

export async function POST(request: Request) {
  if (!isOnlinePaymentConfigured()) return onlinePaymentNotConfiguredResponse();
  const signature = request.headers.get("stripe-signature");
  if (!signature) return Response.json({ error: "Missing Stripe signature.", code: "invalidSignature" }, { status: 400 });

  const raw = await request.text();
  let event: ConnectEventLike;
  try {
    event = getConnectStripe().webhooks.constructEvent(raw, signature, process.env.STRIPE_CONNECT_WEBHOOK_SECRET as string) as ConnectEventLike;
  } catch {
    return Response.json({ error: "Invalid Stripe signature.", code: "invalidSignature" }, { status: 400 });
  }

  try {
    const result = await handleConnectEvent(event);
    return Response.json({ received: true, result });
  } catch (error) {
    console.error("[POST /api/stripe/connect-webhook]", event.type, error);
    return Response.json({ error: "Webhook handling failed." }, { status: 500 });
  }
}
