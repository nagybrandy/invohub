// app/api/shopify/callback+api.ts
// GET - Shopify OAuth redirect target. Verifies Shopify's HMAC, our signed
// state and the signed-in account, registers webhooks with the one-time token
// (never stored), then links the shop. Always a redirect to settings.
import { requireSession, sessionRole } from "@/lib/api/session";
import { assertQuotaAvailable } from "@/lib/billing/enforce";
import { PlanQuotaReachedError } from "@/lib/billing/errors";
import { shopifyConfig } from "@/lib/shopify/config";
import { connectShopifyShop, isNewShopifyConnection, ShopifyShopTakenError } from "@/lib/shopify/connections";
import { finishInstall } from "@/lib/shopify/install";
import { exchangeCode, registerWebhooks } from "@/lib/shopify/oauth";
import { countConnections } from "@/lib/webshop/connections";
import { canManageWebshopConnections } from "@/lib/webshop/permissions";

export async function GET(request: Request) {
  const session = await requireSession(request);
  const viewer = session ? { userId: session.user.id, canManage: canManageWebshopConnections(sessionRole(session)) } : null;
  const cfg = shopifyConfig();
  const location = await finishInstall(cfg, new URL(request.url).searchParams, viewer, Date.now(), {
    exchangeCode: (shop, code) => exchangeCode(cfg!, shop, code, fetch),
    registerWebhooks: (shop, token) => registerWebhooks(cfg!, shop, token, fetch),
    checkQuota: async (userId, shop) => {
      if (await isNewShopifyConnection(userId, shop)) {
        await assertQuotaAvailable(userId, "webshopShops", () => countConnections(userId));
      }
    },
    connect: async (userId, shop) => {
      await connectShopifyShop(userId, shop);
    },
    isQuotaError: (e) => e instanceof PlanQuotaReachedError,
    isShopTakenError: (e) => e instanceof ShopifyShopTakenError,
    log: (m) => console.error(m),
  });
  return new Response(null, { status: 302, headers: { Location: location, "Cache-Control": "no-store" } });
}
