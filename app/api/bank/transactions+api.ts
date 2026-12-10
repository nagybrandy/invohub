// app/api/bank/transactions+api.ts
// GET: paged transactions of the account, optionally by status / import.
import { jsonResponse, requireSession, unauthorizedResponse } from "@/lib/api/session";
import { bankErrorResponse } from "@/lib/bank/http";
import { defaultBankDeps as deps } from "@/lib/bank/deps";
import { parseListQuery } from "@/lib/bank/input";
import { listTransactionsPage } from "@/lib/bank/reconcile";

export async function GET(request: Request) {
  const session = await requireSession(request);
  if (!session) return unauthorizedResponse();
  const q = parseListQuery(new URL(request.url));
  if (!q.ok) return jsonResponse({ error: q.error }, 400);
  try {
    return jsonResponse(await listTransactionsPage(session.user.id, q, deps));
  } catch (e) {
    return bankErrorResponse(e);
  }
}
