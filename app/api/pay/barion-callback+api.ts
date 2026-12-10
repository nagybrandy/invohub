// app/api/pay/barion-callback+api.ts
// Barion's payment callback (PUBLIC). The request is only a hint: we look the
// payment up and re-read its state from Barion with the issuer's POSKey
// (verifyBarionPayment). Always 200 once handled so Barion stops retrying;
// 500 on our own failure so it retries.
import { clientIpFromHeaders } from "@/lib/api/rate-limit";
import { checkRateLimitShared } from "@/lib/api/rate-limit-shared";
import { isBarionConfigured } from "@/lib/payments/online/barion";
import { verifyBarionPayment } from "@/lib/payments/online/barion-checkout";

async function paymentIdFrom(request: Request): Promise<string> {
  const fromQuery = new URL(request.url).searchParams.get("paymentId") ?? new URL(request.url).searchParams.get("PaymentId");
  if (fromQuery) return fromQuery.trim();
  const raw = await request.text().catch(() => "");
  try {
    const parsed = JSON.parse(raw) as { PaymentId?: unknown; paymentId?: unknown };
    const v = parsed.PaymentId ?? parsed.paymentId;
    if (typeof v === "string") return v.trim();
  } catch {
    /* form-encoded */
  }
  const form = new URLSearchParams(raw);
  return (form.get("PaymentId") ?? form.get("paymentId") ?? "").trim();
}

export async function POST(request: Request) {
  if (!isBarionConfigured()) return Response.json({ error: "Barion is not configured." }, { status: 503 });
  const ip = clientIpFromHeaders(request.headers);
  const { allowed } = await checkRateLimitShared(`pay-barion-callback:${ip}`, 120, 60_000);
  if (!allowed) return Response.json({ error: "Too many requests." }, { status: 429 });
  const paymentId = await paymentIdFrom(request);
  if (!/^[A-Za-z0-9-]{8,64}$/.test(paymentId)) return Response.json({ error: "paymentId required." }, { status: 400 });
  try {
    const result = await verifyBarionPayment(paymentId);
    return Response.json({ received: true, result });
  } catch (error) {
    console.error("[POST /api/pay/barion-callback]", error);
    return Response.json({ error: "Verification failed." }, { status: 500 });
  }
}
