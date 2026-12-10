// app/api/shopify/install+api.ts
// GET - starts the Shopify OAuth install (App URL in the Shopify Dev Dashboard,
// and the settings screen's "Connect" button). Always a redirect.
import { requireSession, sessionRole } from "@/lib/api/session";
import { shopifyConfig } from "@/lib/shopify/config";
import { startInstall } from "@/lib/shopify/install";
import { canManageWebshopConnections } from "@/lib/webshop/permissions";

export async function GET(request: Request) {
  const session = await requireSession(request);
  const viewer = session ? { userId: session.user.id, canManage: canManageWebshopConnections(sessionRole(session)) } : null;
  const shop = new URL(request.url).searchParams.get("shop");
  const location = startInstall(shopifyConfig(), shop, viewer, Date.now());
  return new Response(null, { status: 302, headers: { Location: location, "Cache-Control": "no-store" } });
}
