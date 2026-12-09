// app/api/bank/matches/[id]/undo+api.ts
// POST - undo a confirmed or auto match (no time limit). Restores the invoice
// to its pre-payment snapshot; 409 if the invoice changed in the meantime.
import { jsonResponse, requireSession, unauthorizedResponse } from "@/lib/api/session";
import { resolveIdParam } from "@/lib/api/resolve-id-param";
import { actorOf, bankErrorResponse } from "@/lib/bank/http";
import { defaultBankDeps as deps } from "@/lib/bank/deps";
import { undoMatch } from "@/lib/bank/reconcile";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(request);
  if (!session) return unauthorizedResponse();
  const id = await resolveIdParam(request, params);
  try {
    return jsonResponse(await undoMatch(session.user.id, id, actorOf(session), deps));
  } catch (e) {
    return bankErrorResponse(e);
  }
}
