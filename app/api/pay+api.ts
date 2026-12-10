// app/api/pay+api.ts
// PUBLIC (no session) online invoice payment, addressed by the pay token only.
// GET ?token= -> what the pay page shows. POST { token } -> Stripe Checkout URL.
// Rate limited per IP against token enumeration.
import { clientIpFromHeaders } from "@/lib/api/rate-limit";
import { checkRateLimitShared } from "@/lib/api/rate-limit-shared";
import { appBaseUrl } from "@/lib/billing/route-helpers";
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
  const token = new URL(request.url).searchParams.get("token")?.trim() ?? "";
  const view = await getPublicPayView(token, isOnlinePaymentConfigured());
  if (!view) return json({ error: "Not found", code: "notFound" }, 404);
  return json({ invoice: view });
}

export async function POST(request: Request) {
  const blocked = await limited(request, "checkout", 10);
  if (blocked) return blocked;
  if (!isOnlinePaymentConfigured()) return onlinePaymentNotConfiguredResponse();
  const body = (await request.json().catch(() => ({}))) as { token?: unknown };
  const token = typeof body.token === "string" ? body.token.trim() : "";
  const base = appBaseUrl(request);
  if (!base) return onlinePaymentNotConfiguredResponse();
  try {
    const result = await startInvoiceCheckout(getConnectStripe(), { token, baseUrl: base, configured: true });
    if (!result.ok) return json({ error: result.code === "notFound" ? "Not found" : "This invoice cannot be paid online now.", code: result.code }, result.status);
    return json({ url: result.url });
  } catch (error) {
    console.error("[POST /api/pay]", error);
    return json({ error: "The payment could not be started.", code: "stripeError" }, 502);
  }
}
