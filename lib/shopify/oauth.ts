// lib/shopify/oauth.ts
// Authorization code grant for a standalone (non-embedded) app, plus webhook
// registration with the one-time token. InvoHub does NOT keep the access
// token: everything it needs arrives in signed webhooks, so there is no
// Shopify credential at rest. Reconnecting re-runs OAuth.
import { SHOPIFY_API_VERSION, SHOPIFY_SCOPES, SHOPIFY_WEBHOOK_TOPICS, type ShopifyConfig } from "@/lib/shopify/config";

export type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal }) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}>;

const TIMEOUT_MS = 10_000;

export const callbackUrl = (cfg: ShopifyConfig) => `${cfg.appBaseUrl}/api/shopify/callback`;
export const webhookUrl = (cfg: ShopifyConfig) => `${cfg.appBaseUrl}/api/shopify/webhooks`;

export function authorizeUrl(cfg: ShopifyConfig, shop: string, state: string): string {
  const q = new URLSearchParams({
    client_id: cfg.clientId,
    scope: SHOPIFY_SCOPES,
    redirect_uri: callbackUrl(cfg),
    state,
  });
  return `https://${shop}/admin/oauth/authorize?${q.toString()}`;
}

export class ShopifyOAuthError extends Error {
  constructor(public readonly code: "tokenExchangeFailed" | "missingScope" | "webhookRegistrationFailed") {
    super(code);
  }
}

/** Exchanges the code for an (expiring, 1 h) offline token; used once, never stored. */
export async function exchangeCode(cfg: ShopifyConfig, shop: string, code: string, fetchFn: FetchLike): Promise<string> {
  const res = await fetchFn(`https://${shop}/admin/oauth/access_token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams({ client_id: cfg.clientId, client_secret: cfg.clientSecret, code, expiring: "1" }).toString(),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new ShopifyOAuthError("tokenExchangeFailed");
  const body = (await res.json()) as { access_token?: unknown; scope?: unknown };
  if (typeof body.access_token !== "string" || !body.access_token) throw new ShopifyOAuthError("tokenExchangeFailed");
  const granted = typeof body.scope === "string" ? body.scope.split(",").map((s) => s.trim()) : [];
  const ok = SHOPIFY_SCOPES.split(",").every((s) => granted.includes(s) || (s.startsWith("read_") && granted.includes(`write_${s.slice(5)}`)));
  if (!ok) throw new ShopifyOAuthError("missingScope");
  return body.access_token;
}

const CREATE_WEBHOOK = `mutation Create($topic: WebhookSubscriptionTopic!, $input: WebhookSubscriptionInput!) {
  webhookSubscriptionCreate(topic: $topic, webhookSubscription: $input) {
    webhookSubscription { id }
    userErrors { field message }
  }
}`;

/** Subscribes the shop to the topics InvoHub handles. An already-existing subscription counts as success. */
export async function registerWebhooks(cfg: ShopifyConfig, shop: string, token: string, fetchFn: FetchLike): Promise<void> {
  for (const topic of SHOPIFY_WEBHOOK_TOPICS) {
    const res = await fetchFn(`https://${shop}/admin/api/${SHOPIFY_API_VERSION}/graphql.json`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Shopify-Access-Token": token },
      body: JSON.stringify({ query: CREATE_WEBHOOK, variables: { topic, input: { uri: webhookUrl(cfg) } } }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) throw new ShopifyOAuthError("webhookRegistrationFailed");
    const body = (await res.json()) as {
      errors?: unknown;
      data?: { webhookSubscriptionCreate?: { userErrors?: { message?: string }[] } };
    };
    if (body.errors) throw new ShopifyOAuthError("webhookRegistrationFailed");
    const userErrors = body.data?.webhookSubscriptionCreate?.userErrors ?? [];
    const real = userErrors.filter((e) => !/already been taken|already exists/i.test(e.message ?? ""));
    if (real.length > 0) throw new ShopifyOAuthError("webhookRegistrationFailed");
  }
}
