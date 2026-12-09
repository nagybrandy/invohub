// app/api/webshop/review/[id]/discard+api.ts
// "Elvetés": deletes the draft invoice and marks the order discarded. Does not touch the shop order.
import { resolveIdParam } from "@/lib/api/resolve-id-param";
import { jsonResponse, requireSession, sessionRole, unauthorizedResponse } from "@/lib/api/session";
import { canReviewWebshopOrders } from "@/lib/webshop/permissions";
import { discardReviewItem } from "@/lib/webshop/review";

type Params = { id: string };

export async function POST(request: Request, { params }: { params?: Promise<Params> | Params }) {
  const session = await requireSession(request);
  if (!session) return unauthorizedResponse();
  if (!canReviewWebshopOrders(sessionRole(session))) {
    return jsonResponse({ error: "Forbidden", code: "forbidden" }, 403);
  }
  const id = await resolveIdParam(request, params);
  const result = await discardReviewItem(session.user.id, id);
  if (!result.ok) {
    return jsonResponse({ error: "Cannot discard this draft.", code: result.reason }, result.reason === "not_found" ? 404 : 409);
  }
  return jsonResponse({ ok: true });
}
