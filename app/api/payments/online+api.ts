// app/api/payments/online+api.ts
// The issuer's online card payment setup (Stripe Connect).
// GET   -> status. POST -> Stripe-hosted onboarding URL (owner/admin).
// PATCH { enabled } -> switch pay links on/off (owner/admin).
import { jsonResponse, requireSession, unauthorizedResponse } from "@/lib/api/session";
import { appBaseUrl, canChangeBilling, forbiddenResponse } from "@/lib/billing/route-helpers";
import { getCompanyByUserId } from "@/lib/companies/service";
import { getBarionStatus } from "@/lib/payments/online/barion-account";
import { getOnlinePaymentStatus, setOnlinePaymentEnabled, startStripeOnboarding } from "@/lib/payments/online/connect";
import { getConnectStripe, isOnlinePaymentConfigured, onlinePaymentNotConfiguredResponse } from "@/lib/payments/online/stripe";

export async function GET(request: Request) {
  const session = await requireSession(request);
  if (!session) return unauthorizedResponse();
  const configured = isOnlinePaymentConfigured();
  try {
    const status = await getOnlinePaymentStatus(session.user.id, {
      configured,
      stripe: configured ? getConnectStripe() : null,
    });
    const barion = await getBarionStatus(session.user.id);
    return jsonResponse({ status, barion, canManage: canChangeBilling(session) });
  } catch (error) {
    console.error("[GET /api/payments/online]", error);
    return jsonResponse({ error: "Could not load the online payment status." }, 502);
  }
}

export async function POST(request: Request) {
  if (!isOnlinePaymentConfigured()) return onlinePaymentNotConfiguredResponse();
  const session = await requireSession(request);
  if (!session) return unauthorizedResponse();
  if (!canChangeBilling(session)) return forbiddenResponse();
  const base = appBaseUrl(request);
  if (!base) return onlinePaymentNotConfiguredResponse();
  const company = await getCompanyByUserId(session.user.id);
  try {
    const { url } = await startStripeOnboarding(getConnectStripe(), {
      userId: session.user.id,
      email: session.user.email,
      country: company?.country,
      baseUrl: base,
    });
    return jsonResponse({ url });
  } catch (error) {
    console.error("[POST /api/payments/online]", error);
    return jsonResponse({ error: "Stripe onboarding could not be started.", code: "stripeError" }, 502);
  }
}

export async function PATCH(request: Request) {
  const session = await requireSession(request);
  if (!session) return unauthorizedResponse();
  if (!canChangeBilling(session)) return forbiddenResponse();
  const body = (await request.json().catch(() => ({}))) as { enabled?: unknown };
  if (typeof body.enabled !== "boolean") return jsonResponse({ error: "enabled (boolean) required." }, 400);
  const ok = await setOnlinePaymentEnabled(session.user.id, body.enabled);
  if (!ok) return jsonResponse({ error: "No connected payment account.", code: "notConnected" }, 404);
  return jsonResponse({ enabled: body.enabled });
}
