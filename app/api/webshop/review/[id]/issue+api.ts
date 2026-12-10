// app/api/webshop/review/[id]/issue+api.ts
// "Kiállítás": finalizes the draft through the normal path (never automatic).
import { resolveIdParam } from "@/lib/api/resolve-id-param";
import { jsonResponse, requireSession, sessionRole, unauthorizedResponse } from "@/lib/api/session";
import { canReviewWebshopOrders } from "@/lib/webshop/permissions";
import { issueReviewItem } from "@/lib/webshop/review";

type Params = { id: string };

const STATUS: Record<string, number> = {
  not_found: 404,
  blocking: 409,
  not_draft: 409,
  buyer_address_missing: 422,
  company_profile_incomplete: 422,
};

export async function POST(request: Request, { params }: { params?: Promise<Params> | Params }) {
  const session = await requireSession(request);
  if (!session) return unauthorizedResponse();
  if (!canReviewWebshopOrders(sessionRole(session))) {
    return jsonResponse({ error: "Forbidden", code: "forbidden" }, 403);
  }
  const id = await resolveIdParam(request, params);
  const result = await issueReviewItem(session.user.id, id);
  if (!result.ok) {
    return jsonResponse({ error: "Cannot issue this draft.", code: result.reason }, STATUS[result.reason] ?? 409);
  }
  return jsonResponse({ invoiceId: result.invoiceId, ...(result.paidMarkFailed ? { paidMarkFailed: true } : {}) });
}
