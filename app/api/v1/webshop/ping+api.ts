// app/api/v1/webshop/ping+api.ts
// POST /api/v1/webshop/ping - "Kapcsolat tesztelése". Stamps lastSeenAt (which
// flips a pending connection to active) and answers with the connection.
import { jsonApiResponse, requireApiKeyForV1 } from "@/lib/api/api-key-auth";
import { isWebshopKeyScopes } from "@/lib/api-keys/scopes";
import { findConnectionByApiKeyId, webshopStore } from "@/lib/webshop/store";

export async function POST(request: Request) {
  const auth = await requireApiKeyForV1(request, { scope: "webshop:orders" });
  if (!auth.ok) return auth.response;

  const connection = isWebshopKeyScopes(auth.apiKey.scopes ?? null)
    ? await findConnectionByApiKeyId(auth.apiKey.id)
    : null;
  if (!connection) {
    return jsonApiResponse({ error: "This API key has no webshop connection.", code: "noWebshopConnection" }, 403);
  }
  if (connection.status === "disabled") {
    return jsonApiResponse({ error: "This webshop connection is disabled.", code: "connectionDisabled" }, 403);
  }

  const body = (await request.json().catch(() => ({}))) as { mode?: unknown; pluginVersion?: unknown };
  const mode = body?.mode === "test" ? "test" : "live";
  const pluginVersion =
    typeof body?.pluginVersion === "string" && body.pluginVersion.length <= 40 ? body.pluginVersion : undefined;

  const now = new Date();
  await webshopStore.touchConnection(connection.id, { mode, pluginVersion, now });

  return jsonApiResponse({
    ok: true,
    connection: { name: connection.name ?? "", status: connection.status === "pending" ? "active" : connection.status },
    mode,
    serverTime: now.toISOString(),
  });
}
