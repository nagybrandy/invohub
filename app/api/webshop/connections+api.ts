// app/api/webshop/connections+api.ts
// Session-authenticated: list (everyone, read-only for accountant/viewer) and
// create (owner/admin only). The secret key is in the 201 response ONCE.
import { jsonResponse, requireSession, sessionRole, unauthorizedResponse } from "@/lib/api/session";
import { countConnections, createConnection, listConnections, WebshopValidationError } from "@/lib/webshop/connections";
import { assertQuotaAvailable } from "@/lib/billing/enforce";
import { PlanQuotaReachedError, planQuotaResponse } from "@/lib/billing/errors";
import { canManageWebshopConnections } from "@/lib/webshop/permissions";
import { shopifyConnectEnabled } from "@/lib/shopify/config";

export async function GET(request: Request) {
  const session = await requireSession(request);
  if (!session) return unauthorizedResponse();
  const connections = await listConnections(session.user.id);
  return jsonResponse({
    connections,
    canManage: canManageWebshopConnections(sessionRole(session)),
    shopifyConnect: shopifyConnectEnabled(),
  });
}

export async function POST(request: Request) {
  const session = await requireSession(request);
  if (!session) return unauthorizedResponse();
  if (!canManageWebshopConnections(sessionRole(session))) {
    return jsonResponse({ error: "Forbidden", code: "forbidden" }, 403);
  }

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  try {
    await assertQuotaAvailable(session.user.id, "webshopShops", () => countConnections(session.user.id));
    const created = await createConnection(session.user.id, {
      platform: body.platform,
      name: body.name,
      shopUrl: body.shopUrl,
    });
    return Response.json(created, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof PlanQuotaReachedError) return planQuotaResponse(error);
    if (error instanceof WebshopValidationError) {
      return jsonResponse({ error: "Invalid input.", code: error.code }, 400);
    }
    // Never log request bodies or key material.
    console.error("[webshop connections POST]", error instanceof Error ? error.message : "unknown error");
    return jsonResponse({ error: "Failed to create the connection.", code: "internalError" }, 500);
  }
}
