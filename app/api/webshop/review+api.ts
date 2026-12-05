// app/api/webshop/review+api.ts
// Webshop drafts waiting for a human decision, newest first (spec §10.2).
import { jsonResponse, requireSession, unauthorizedResponse } from "@/lib/api/session";
import { listReview } from "@/lib/webshop/review";
import { REASON_CODES } from "@/lib/webshop/types";

export async function GET(request: Request) {
  const session = await requireSession(request);
  if (!session) return unauthorizedResponse();
  const raw = new URL(request.url).searchParams.get("reason");
  const reason = raw && (REASON_CODES as readonly string[]).includes(raw) ? raw : undefined;
  return jsonResponse(await listReview(session.user.id, { reason }));
}
