// app/api/bank/transactions/[id]/ignore+api.ts
// POST - Figyelmen kivul.
import { jsonResponse, requireSession, unauthorizedResponse } from "@/lib/api/session";
import { resolveIdParam } from "@/lib/api/resolve-id-param";
import { actorOf, bankErrorResponse } from "@/lib/bank/http";
import { defaultBankDeps as deps } from "@/lib/bank/deps";
import { parseIgnoreInput } from "@/lib/bank/input";
import { ignoreTransaction } from "@/lib/bank/reconcile";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(request);
  if (!session) return unauthorizedResponse();
  const id = await resolveIdParam(request, params);
  const parsed = parseIgnoreInput(await request.json().catch(() => null));
  if (!parsed.ok) return jsonResponse({ error: "invalid", detail: parsed.error }, 400);
  try {
    return jsonResponse({ transaction: await ignoreTransaction(session.user.id, id, actorOf(session), deps, parsed.reason) });
  } catch (e) {
    return bankErrorResponse(e);
  }
}
