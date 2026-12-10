// lib/payments/online/barion.ts
// Barion Smart Gateway as the second online payment provider.
//
// Each issuer uses THEIR OWN Barion shop: they paste its secret POSKey and
// their Barion wallet e-mail (the Payee) in Settings > Online fizetés. The
// POSKey is stored encrypted (lib/payments/credentials.ts) and only ever
// sent to Barion. Money goes straight to the issuer's Barion wallet.
//
// API shapes follow Barion's official client library (barion/barion-web-php):
// POST {api}/v2/Payment/Start, GET {api}/v4/Payment/{id}/PaymentState, the
// POSKey in the `x-pos-key` header (v2 Start also gets it in the body).
// Barion's callback is treated as an untrusted "go and check" ping: the
// payment state is always re-read from Barion with the issuer's POSKey.
import { decryptPaymentSecret, encryptPaymentSecret, isPaymentCredentialsEncryptionConfigured } from "@/lib/payments/credentials";

type Env = Record<string, string | undefined>;
export type FetchLike = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;
type Obj = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Sandbox by default; the owner switches BARION_API_BASE/BARION_WEB_BASE to production on purpose. */
export const BARION_TEST_API = "https://api.test.barion.com";
export const BARION_TEST_WEB = "https://secure.test.barion.com/Pay";

export const BARION_CURRENCIES = ["HUF", "EUR", "USD", "CZK"] as const;

export function barionEndpoints(env: Env = process.env) {
  return {
    api: (env.BARION_API_BASE?.trim() || BARION_TEST_API).replace(/\/+$/, ""),
    web: (env.BARION_WEB_BASE?.trim() || BARION_TEST_WEB).replace(/\/+$/, ""),
  };
}

/** Barion is usable when payment secrets can be encrypted at rest. */
export const isBarionConfigured = (): boolean => isPaymentCredentialsEncryptionConfigured();

/** Barion takes HUF in whole forints; other currencies with two decimals. */
export function barionAmount(amount: number, currency: string): number {
  return currency.toUpperCase() === "HUF" ? Math.round(amount) : Math.round(amount * 100) / 100;
}

export const isBarionCurrency = (currency: string): boolean =>
  (BARION_CURRENCIES as readonly string[]).includes(currency.toUpperCase());

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const POS_KEY_RE = /^[A-Za-z0-9-]{16,64}$/;

export type BarionCredentialsInput = { posKey: string; payee: string };
export function validateBarionCredentials(input: Partial<BarionCredentialsInput>):
  | { ok: true; value: BarionCredentialsInput }
  | { ok: false; field: "posKey" | "payee" } {
  const posKey = typeof input.posKey === "string" ? input.posKey.trim() : "";
  const payee = typeof input.payee === "string" ? input.payee.trim().toLowerCase() : "";
  if (!POS_KEY_RE.test(posKey)) return { ok: false, field: "posKey" };
  if (!EMAIL_RE.test(payee) || payee.length > 254) return { ok: false, field: "payee" };
  return { ok: true, value: { posKey, payee } };
}

export const sealBarionPosKey = (posKey: string, userId: string) => encryptPaymentSecret(posKey, userId, "barion");
export const openBarionPosKey = (stored: string, userId: string) => decryptPaymentSecret(stored, userId, "barion");

export class BarionError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
    this.name = "BarionError";
  }
}

function errorsOf(body: Obj | null): string {
  const errors = Array.isArray(body?.Errors) ? body!.Errors : [];
  return errors.map((e: Obj) => String(e?.ErrorCode ?? e?.Title ?? "error")).join(", ") || "unknown";
}

export type BarionStartInput = {
  posKey: string;
  payee: string;
  paymentRequestId: string;
  amount: number;
  currency: string;
  invoiceNumber: string;
  itemName: string;
  locale: "hu" | "en";
  redirectUrl: string;
  callbackUrl: string;
};

export async function startBarionPayment(
  input: BarionStartInput,
  options: { fetch?: FetchLike; env?: Env } = {}
): Promise<{ paymentId: string; gatewayUrl: string }> {
  const { api, web } = barionEndpoints(options.env);
  const doFetch = options.fetch ?? (fetch as unknown as FetchLike);
  const total = barionAmount(input.amount, input.currency);
  const res = await doFetch(`${api}/v2/Payment/Start`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-pos-key": input.posKey },
    body: JSON.stringify({
      POSKey: input.posKey,
      PaymentType: "Immediate",
      GuestCheckOut: true,
      FundingSources: ["All"],
      PaymentRequestId: input.paymentRequestId,
      PaymentWindow: "00:30:00",
      Locale: input.locale === "hu" ? "hu-HU" : "en-US",
      Currency: input.currency.toUpperCase(),
      OrderNumber: input.invoiceNumber,
      RedirectUrl: input.redirectUrl,
      CallbackUrl: input.callbackUrl,
      Transactions: [
        {
          POSTransactionId: input.paymentRequestId,
          Payee: input.payee,
          Total: total,
          Comment: input.invoiceNumber,
          Items: [
            {
              Name: input.itemName.slice(0, 250),
              Description: input.invoiceNumber,
              Quantity: 1,
              Unit: "db",
              UnitPrice: total,
              ItemTotal: total,
              SKU: input.invoiceNumber.slice(0, 100),
            },
          ],
        },
      ],
    }),
  });
  const body = (await res.json().catch(() => null)) as Obj | null;
  const paymentId = typeof body?.PaymentId === "string" ? body.PaymentId : "";
  if (!res.ok || !paymentId) throw new BarionError(`Barion Payment/Start failed: ${errorsOf(body)}`, res.status);
  const gatewayUrl = typeof body?.GatewayUrl === "string" && body.GatewayUrl ? body.GatewayUrl : `${web}?id=${encodeURIComponent(paymentId)}`;
  return { paymentId, gatewayUrl };
}

export type BarionPaymentState = { status: string; total: number | null; currency: string | null; completedAt: string | null };

export async function getBarionPaymentState(
  posKey: string,
  paymentId: string,
  options: { fetch?: FetchLike; env?: Env } = {}
): Promise<BarionPaymentState> {
  const { api } = barionEndpoints(options.env);
  const doFetch = options.fetch ?? (fetch as unknown as FetchLike);
  const res = await doFetch(`${api}/v4/Payment/${encodeURIComponent(paymentId)}/PaymentState`, {
    method: "GET",
    headers: { "x-pos-key": posKey },
  });
  const body = (await res.json().catch(() => null)) as Obj | null;
  if (!res.ok || !body || typeof body.Status !== "string") throw new BarionError(`Barion PaymentState failed: ${errorsOf(body)}`, res.status);
  return {
    status: body.Status,
    total: typeof body.Total === "number" ? body.Total : null,
    currency: typeof body.Currency === "string" ? body.Currency : null,
    completedAt: typeof body.CompletedAt === "string" ? body.CompletedAt : null,
  };
}
