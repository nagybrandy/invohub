// app/api/pay+api.ts
// PUBLIC (no session) online invoice payment, addressed by the pay token only.
// GET ?token= -> what the pay page shows. POST { token, provider } -> Stripe Checkout / Barion gateway URL.
// Rate limited per IP against token enumeration.
import { clientIpFromHeaders } from "@/lib/api/rate-limit";
import { checkRateLimitShared } from "@/lib/api/rate-limit-shared";
import { appBaseUrl } from "@/lib/billing/route-helpers";
import { isBarionConfigured } from "@/lib/payments/online/barion";
import { startBarionCheckout, syncReturnedBarionPayments } from "@/lib/payments/online/barion-checkout";
import { getPublicPayView, startInvoiceCheckout } from "@/lib/payments/online/checkout";
import { getConnectStripe, isOnlinePaymentConfigured, onlinePaymentNotConfiguredResponse } from "@/lib/payments/online/stripe";

const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

async function limited(request: Request, bucket: string, limit: number): Promise<Response | null> {
  const ip = clientIpFromHeaders(request.headers);
  const { allowed } = await checkRateLimitShared(`pay-${bucket}:${ip}`, limit, 60_000);
  return allowed ? null : json({ error: "Too many requests. Please try again shortly." }, 429);
}

export async function GET(request: Request) {
  const blocked = await limited(request, "view", 30);
  if (blocked) return blocked;
  const params = new URL(request.url).searchParams;
  const token = params.get("token")?.trim() ?? "";
  // Back from the Barion gateway: re-check the payment with Barion first so the page shows the outcome.
  if (params.get("result") === "barion" && isBarionConfigured()) {
    await syncReturnedBarionPayments(token, isOnlinePaymentConfigured());
  }
  const view = await getPublicPayView(token, isOnlinePaymentConfigured());
  if (!view) return json({ error: "Not found", code: "notFound" }, 404);
  return json({ invoice: view });
}

export async function POST(request: Request) {
  const blocked = await limited(request, "checkout", 10);
  if (blocked) return blocked;
  const body = (await request.json().catch(() => ({}))) as { token?: unknown; provider?: unknown };
  const token = typeof body.token === "string" ? body.token.trim() : "";
  const provider = body.provider === "barion" ? "barion" : "stripe";
  const stripeConfigured = isOnlinePaymentConfigured();
  if (provider === "stripe" ? !stripeConfigured : !isBarionConfigured()) return onlinePaymentNotConfiguredResponse();
  const base = appBaseUrl(request);
  if (!base) return onlinePaymentNotConfiguredResponse();
  try {
    const result =
      provider === "barion"
        ? await startBarionCheckout({ token, baseUrl: base, configured: stripeConfigured })
        : await startInvoiceCheckout(getConnectStripe(), { token, baseUrl: base, configured: true });
    if (!result.ok) return json({ error: result.code === "notFound" ? "Not found" : "This invoice cannot be paid online now.", code: result.code }, result.status);
    return json({ url: result.url });
  } catch (error) {
    console.error("[POST /api/pay]", provider, error);
    return json({ error: "The payment could not be started.", code: "providerError" }, 502);
  }
}
