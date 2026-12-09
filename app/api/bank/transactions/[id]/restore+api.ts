// app/api/bank/transactions/[id]/restore+api.ts
// POST - restore an ignored item.
import { jsonResponse, requireSession, unauthorizedResponse } from "@/lib/api/session";
import { resolveIdParam } from "@/lib/api/resolve-id-param";
import { actorOf, bankErrorResponse } from "@/lib/bank/http";
import { defaultBankDeps as deps } from "@/lib/bank/deps";
import { restoreTransaction } from "@/lib/bank/reconcile";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(request);
  if (!session) return unauthorizedResponse();
  const id = await resolveIdParam(request, params);
  try {
    return jsonResponse({ transaction: await restoreTransaction(session.user.id, id, actorOf(session), deps) });
  } catch (e) {
    return bankErrorResponse(e);
  }
}
