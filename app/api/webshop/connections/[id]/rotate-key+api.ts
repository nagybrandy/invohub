// app/api/webshop/connections/[id]/rotate-key+api.ts
// "Kulcs cseréje": new key in, old key deleted at once. The new secret is
// returned once and is never retrievable again.
import { resolveIdParam } from "@/lib/api/resolve-id-param";
import { jsonResponse, requireSession, sessionRole, unauthorizedResponse } from "@/lib/api/session";
import { rotateConnectionKey } from "@/lib/webshop/connections";
import { canManageWebshopConnections } from "@/lib/webshop/permissions";

type Params = { id: string };

export async function POST(request: Request, { params }: { params?: Promise<Params> | Params }) {
  const session = await requireSession(request);
  if (!session) return unauthorizedResponse();
  if (!canManageWebshopConnections(sessionRole(session))) {
    return jsonResponse({ error: "Forbidden", code: "forbidden" }, 403);
  }
  const id = await resolveIdParam(request, params);
  const key = await rotateConnectionKey(session.user.id, id);
  if (!key) return jsonResponse({ error: "Not found" }, 404);
  return Response.json(key, { headers: { "Cache-Control": "no-store" } });
}
