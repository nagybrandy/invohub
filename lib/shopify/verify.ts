// lib/shopify/verify.ts
// Request authenticity checks for the Shopify app (no I/O):
//   - webhook: X-Shopify-Hmac-Sha256 = base64(HMAC-SHA256(client secret, raw body))
//   - OAuth callback: hex HMAC over the other query params, sorted, joined with &
//   - shop domain: only <name>.myshopify.com, never a merchant custom domain
import { createHmac, timingSafeEqual } from "crypto";

const SHOP_DOMAIN = /^[a-zA-Z0-9][a-zA-Z0-9-]*\.myshopify\.com$/;
/** Shopify signs the callback with a unix timestamp; older links are refused. */
export const OAUTH_CALLBACK_MAX_AGE_MS = 10 * 60_000;

export function isValidShopDomain(shop: unknown): shop is string {
  return typeof shop === "string" && shop.length <= 255 && SHOP_DOMAIN.test(shop);
}

function safeEqual(a: Buffer, b: Buffer): boolean {
  return a.length === b.length && a.length > 0 && timingSafeEqual(a, b);
}

export function verifyWebhookHmac(rawBody: string, header: string | null | undefined, secret: string): boolean {
  if (!secret || !header) return false;
  const expected = createHmac("sha256", secret).update(rawBody, "utf8").digest();
  let given: Buffer;
  try {
    given = Buffer.from(header.trim(), "base64");
  } catch {
    return false;
  }
  return safeEqual(expected, given);
}

export type OAuthCallbackResult =
  | { ok: true; shop: string; code: string; state: string }
  | { ok: false; reason: "missingParams" | "badHmac" | "expired" | "badShop" };

export function verifyOAuthCallback(query: URLSearchParams, secret: string, nowMs: number): OAuthCallbackResult {
  const hmac = query.get("hmac");
  const code = query.get("code");
  const shop = query.get("shop");
  const state = query.get("state");
  const timestamp = query.get("timestamp");
  if (!secret || !hmac || !code || !shop || !state || !timestamp) return { ok: false, reason: "missingParams" };

  const message = [...query.entries()]
    .filter(([k]) => k !== "hmac" && k !== "signature")
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join("&");
  const expected = Buffer.from(createHmac("sha256", secret).update(message).digest("hex"), "utf8");
  if (!safeEqual(expected, Buffer.from(hmac, "utf8"))) return { ok: false, reason: "badHmac" };

  const ts = Number(timestamp) * 1000;
  if (!Number.isFinite(ts) || Math.abs(nowMs - ts) > OAUTH_CALLBACK_MAX_AGE_MS) return { ok: false, reason: "expired" };
  if (!isValidShopDomain(shop)) return { ok: false, reason: "badShop" };
  return { ok: true, shop: shop.toLowerCase(), code, state };
}

/**
 * What a person types or pastes -> "<name>.myshopify.com", or null.
 * Accepts "name", "name.myshopify.com", "https://name.myshopify.com/..." and
 * the admin URL "https://admin.shopify.com/store/name/...". A custom domain
 * (mybolt.hu) cannot be resolved here: Shopify needs the myshopify.com name.
 */
export function normalizeShopifyDomain(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  let s = raw.trim().toLowerCase();
  if (!s || s.length > 300) return null;
  const admin = s.match(/^(?:https?:\/\/)?admin\.shopify\.com\/store\/([a-z0-9][a-z0-9-]*)/);
  if (admin) s = admin[1];
  s = s.replace(/^https?:\/\//, "").replace(/[/?#].*$/, "");
  if (/^[a-z0-9][a-z0-9-]*$/.test(s)) s = `${s}.myshopify.com`;
  return isValidShopDomain(s) ? s : null;
}
