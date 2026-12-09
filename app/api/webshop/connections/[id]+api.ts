// app/api/webshop/connections/[id]+api.ts
// DELETE = "Kapcsolat bontása": revokes the key, keeps invoices, drafts and history.
import { resolveIdParam } from "@/lib/api/resolve-id-param";
import { jsonResponse, requireSession, sessionRole, unauthorizedResponse } from "@/lib/api/session";
import { disableConnection } from "@/lib/webshop/connections";
import { canManageWebshopConnections } from "@/lib/webshop/permissions";

type Params = { id: string };

export async function DELETE(request: Request, { params }: { params?: Promise<Params> | Params }) {
  const session = await requireSession(request);
  if (!session) return unauthorizedResponse();
  if (!canManageWebshopConnections(sessionRole(session))) {
    return jsonResponse({ error: "Forbidden", code: "forbidden" }, 403);
  }
  const id = await resolveIdParam(request, params);
  const ok = await disableConnection(session.user.id, id);
  if (!ok) return jsonResponse({ error: "Not found" }, 404);
  return new Response(null, { status: 204 });
}
