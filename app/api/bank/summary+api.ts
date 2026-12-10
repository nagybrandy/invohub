// app/api/bank/summary+api.ts
// GET: how many payments wait for matching + the latest import time.
import { jsonResponse, requireSession, unauthorizedResponse } from "@/lib/api/session";
import { bankErrorResponse } from "@/lib/bank/http";
import { defaultBankDeps as deps } from "@/lib/bank/deps";
import { bankSummary } from "@/lib/bank/reconcile";

export async function GET(request: Request) {
  const session = await requireSession(request);
  if (!session) return unauthorizedResponse();
  try {
    return jsonResponse(await bankSummary(session.user.id, deps));
  } catch (e) {
    return bankErrorResponse(e);
  }
}
