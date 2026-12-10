// lib/shopify/config.ts
// Shopify app settings. Secrets come only from the environment (the owner adds
// SHOPIFY_CLIENT_ID / SHOPIFY_CLIENT_SECRET in Vercel); nothing is committed.
export const SHOPIFY_API_VERSION = "2026-10";
/** read_orders covers orders/paid and refunds/create. Protected customer data: name, email, address. */
export const SHOPIFY_SCOPES = "read_orders";
export const SHOPIFY_WEBHOOK_TOPICS = ["ORDERS_PAID", "REFUNDS_CREATE", "APP_UNINSTALLED"] as const;

export type ShopifyConfig = { clientId: string; clientSecret: string; appBaseUrl: string };

/** Trusted app origin (never the request Host header). */
export function appBaseUrl(env: Record<string, string | undefined>): string {
  return (env.BETTER_AUTH_URL?.trim() || env.EXPO_PUBLIC_AUTH_BASE_URL?.trim() || "https://www.invohub.hu").replace(/\/+$/, "");
}

/** Null until both credentials are configured: the routes then answer 503 and the UI hides "Connect". */
export function shopifyConfig(env: Record<string, string | undefined> = process.env): ShopifyConfig | null {
  const clientId = env.SHOPIFY_CLIENT_ID?.trim();
  const clientSecret = env.SHOPIFY_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) return null;
  return { clientId, clientSecret, appBaseUrl: appBaseUrl(env) };
}

/**
 * Whether the settings screen offers "Connect Shopify". Off until the owner
 * turns it on (SHOPIFY_CONNECT_ENABLED=1): before the app has public
 * distribution on Shopify, only the owner's own dev stores can install it.
 */
export function shopifyConnectEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.SHOPIFY_CONNECT_ENABLED?.trim() === "1" && shopifyConfig(env) !== null;
}
