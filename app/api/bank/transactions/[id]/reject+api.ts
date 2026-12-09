// app/api/bank/transactions/[id]/reject+api.ts
// POST { invoiceId } - "Nem ez". A rejected pair is never auto-confirmed.
import { jsonResponse, requireSession, unauthorizedResponse } from "@/lib/api/session";
import { resolveIdParam } from "@/lib/api/resolve-id-param";
import { actorOf, bankErrorResponse } from "@/lib/bank/http";
import { defaultBankDeps as deps } from "@/lib/bank/deps";
import { parseRejectInput } from "@/lib/bank/input";
import { rejectCandidate } from "@/lib/bank/reconcile";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(request);
  if (!session) return unauthorizedResponse();
  const id = await resolveIdParam(request, params);
  const parsed = parseRejectInput(await request.json().catch(() => null));
  if (!parsed.ok) return jsonResponse({ error: "invalid", detail: parsed.error }, 400);
  try {
    return jsonResponse({ transaction: await rejectCandidate(session.user.id, id, parsed.invoiceId, actorOf(session), deps) });
  } catch (e) {
    return bankErrorResponse(e);
  }
}
