// app/api/invoices/[id]/pay-link+api.ts
// POST -> the invoice's public online-payment page URL (token created once).
// `active` says whether the page can take a card payment right now.
import { jsonResponse, requireSession, unauthorizedResponse } from "@/lib/api/session";
import { resolveIdParam } from "@/lib/api/resolve-id-param";
import { appBaseUrl } from "@/lib/billing/route-helpers";
import { getInvoiceById } from "@/lib/invoices/service";
import { onlinePayability } from "@/lib/payments/online/eligibility";
import { getPaymentAccount, ensureInvoicePayToken } from "@/lib/payments/online/store";
import { isOnlinePaymentConfigured } from "@/lib/payments/online/stripe";
import { buildPayPageUrl, createPayToken } from "@/lib/payments/online/token";

type Params = { id: string };

export async function POST(request: Request, { params }: { params: Promise<Params> }) {
  const session = await requireSession(request);
  if (!session) return unauthorizedResponse();
  const id = await resolveIdParam(request, params);
  const invoice = id ? await getInvoiceById(session.user.id, id) : null;
  if (!invoice) return jsonResponse({ error: "Not found" }, 404);

  const payability = onlinePayability(invoice);
  if (!payability.ok) return jsonResponse({ error: "This invoice cannot be paid online.", code: "notPayable", reason: payability.reason }, 409);

  const account = await getPaymentAccount(session.user.id, "stripe");
  const active = isOnlinePaymentConfigured() && Boolean(account?.chargesEnabled && account.enabled);
  if (!active) return jsonResponse({ error: "Online payment is not set up.", code: "onlinePaymentInactive" }, 409);

  const base = appBaseUrl(request);
  if (!base) return jsonResponse({ error: "App URL is not configured." }, 503);
  const token = await ensureInvoicePayToken(session.user.id, invoice.id, createPayToken());
  if (!token) return jsonResponse({ error: "Not found" }, 404);
  return jsonResponse({ url: buildPayPageUrl(base, token), amount: payability.amount, currency: payability.currency });
}
