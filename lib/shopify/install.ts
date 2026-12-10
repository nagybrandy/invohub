// lib/shopify/install.ts
// The two OAuth steps as testable functions (routes only wire real deps).
//   start:    signed-in owner/admin + valid shop -> redirect to Shopify's consent page
//   callback: Shopify HMAC + fresh timestamp + our signed state + same account
//             -> exchange code -> register webhooks -> link the shop
// Every outcome is a redirect back to the webshop settings screen with a
// result code, never an error page with details.
import { isValidShopDomain, verifyOAuthCallback } from "@/lib/shopify/verify";
import { createState, verifyState } from "@/lib/shopify/state";
import { authorizeUrl, ShopifyOAuthError } from "@/lib/shopify/oauth";
import { appBaseUrl, type ShopifyConfig } from "@/lib/shopify/config";

export type InstallResultCode =
  | "connected"
  | "notConfigured"
  | "invalidShop"
  | "forbidden"
  | "invalidRequest"
  | "accountMismatch"
  | "shopTaken"
  | "quotaReached"
  | "tokenExchangeFailed"
  | "missingScope"
  | "webhookRegistrationFailed"
  | "internalError";

export const settingsUrl = (base: string, params: Record<string, string>) =>
  `${base}/settings/webshop?${new URLSearchParams(params).toString()}`;

export type Viewer = { userId: string; canManage: boolean } | null;

export function startInstall(cfg: ShopifyConfig | null, shopParam: string | null, viewer: Viewer, nowMs: number): string {
  const base = cfg?.appBaseUrl ?? appBaseUrl(process.env);
  if (!cfg) return settingsUrl(base, { shopify: "notConfigured" });
  const shop = shopParam?.trim().toLowerCase() ?? "";
  if (!isValidShopDomain(shop)) return settingsUrl(base, { shopify: "invalidShop" });
  // Not signed in (e.g. install started from Shopify): the settings screen
  // shows the shop and a Connect button once the person has logged in.
  if (!viewer) return settingsUrl(base, { shopifyShop: shop });
  if (!viewer.canManage) return settingsUrl(base, { shopify: "forbidden" });
  return authorizeUrl(cfg, shop, createState(viewer.userId, shop, cfg.clientSecret, nowMs));
}

export type CallbackDeps = {
  exchangeCode: (shop: string, code: string) => Promise<string>;
  registerWebhooks: (shop: string, token: string) => Promise<void>;
  /** Throws a QuotaError when a new connection would exceed the plan. */
  checkQuota: (userId: string, shop: string) => Promise<void>;
  connect: (userId: string, shop: string) => Promise<void>;
  isQuotaError: (e: unknown) => boolean;
  isShopTakenError: (e: unknown) => boolean;
  log: (message: string) => void;
};

export async function finishInstall(
  cfg: ShopifyConfig | null,
  query: URLSearchParams,
  viewer: Viewer,
  nowMs: number,
  deps: CallbackDeps
): Promise<string> {
  const base = cfg?.appBaseUrl ?? appBaseUrl(process.env);
  const done = (code: InstallResultCode) => settingsUrl(base, { shopify: code });
  if (!cfg) return done("notConfigured");

  const verified = verifyOAuthCallback(query, cfg.clientSecret, nowMs);
  if (!verified.ok) return done("invalidRequest");
  const state = verifyState(verified.state, cfg.clientSecret, nowMs);
  if (!state.ok || state.shop !== verified.shop) return done("invalidRequest");
  if (!viewer || viewer.userId !== state.userId) return done("accountMismatch");
  if (!viewer.canManage) return done("forbidden");

  try {
    await deps.checkQuota(viewer.userId, verified.shop);
    const token = await deps.exchangeCode(verified.shop, verified.code);
    await deps.registerWebhooks(verified.shop, token);
    await deps.connect(viewer.userId, verified.shop);
    return done("connected");
  } catch (error) {
    if (deps.isQuotaError(error)) return done("quotaReached");
    if (deps.isShopTakenError(error)) return done("shopTaken");
    if (error instanceof ShopifyOAuthError) return done(error.code);
    deps.log(`[shopify callback] ${error instanceof Error ? error.message : "unknown error"}`);
    return done("internalError");
  }
}
