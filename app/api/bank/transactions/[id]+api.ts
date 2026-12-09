// app/api/bank/transactions/[id]+api.ts
// GET: one transaction with ranked candidates, why-review codes and its history.
import { jsonResponse, requireSession, unauthorizedResponse } from "@/lib/api/session";
import { resolveIdParam } from "@/lib/api/resolve-id-param";
import { bankErrorResponse } from "@/lib/bank/http";
import { defaultBankDeps as deps } from "@/lib/bank/deps";
import { getTransactionDetail } from "@/lib/bank/reconcile";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(request);
  if (!session) return unauthorizedResponse();
  const id = await resolveIdParam(request, params);
  try {
    return jsonResponse(await getTransactionDetail(session.user.id, id, deps));
  } catch (e) {
    return bankErrorResponse(e);
  }
}
