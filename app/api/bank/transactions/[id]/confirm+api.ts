// app/api/bank/transactions/[id]/confirm+api.ts
// POST { allocations: [{ invoiceId, amount }] }. A shortfall is a partial
// payment (the invoice stays "partially_paid"); there is no waive option.
import { jsonResponse, requireSession, unauthorizedResponse } from "@/lib/api/session";
import { resolveIdParam } from "@/lib/api/resolve-id-param";
import { actorOf, bankErrorResponse } from "@/lib/bank/http";
import { defaultBankDeps as deps } from "@/lib/bank/deps";
import { parseConfirmInput } from "@/lib/bank/input";
import { confirmAllocations } from "@/lib/bank/reconcile";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(request);
  if (!session) return unauthorizedResponse();
  const id = await resolveIdParam(request, params);
  const parsed = parseConfirmInput(await request.json().catch(() => null));
  if (!parsed.ok) return jsonResponse({ error: "invalid", detail: parsed.error }, 400);
  try {
    const r = await confirmAllocations(session.user.id, id, parsed.allocations, actorOf(session), deps);
    return jsonResponse(r);
  } catch (e) {
    return bankErrorResponse(e);
  }
}
