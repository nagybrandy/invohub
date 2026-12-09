// app/api/assistant/consent+api.ts
// The person's agreement that the AI assistant may send data to the external AI provider
// (App Store guideline 5.1.2(i)). POST { agree: true } records it, { agree: false }
// withdraws it. Only exists while the assistant is on for this person.
import { track } from "@/lib/analytics/track";
import { jsonResponse, requireSession, unauthorizedResponse } from "@/lib/api/session";
import { isAssistantEnabledFor } from "@/lib/assistant/config";
import { aiConsentPersonId, setAiConsent } from "@/lib/assistant/consent";

type SessionLike = { user: { id: string; email?: string | null }; scope?: { actorId?: string } };

export async function POST(request: Request) {
  const session = (await requireSession(request)) as SessionLike | null;
  if (!session) return unauthorizedResponse();
  const who = { accountId: session.user.id, actorId: session.scope?.actorId, email: session.user.email ?? undefined };
  if (!isAssistantEnabledFor(who)) return jsonResponse({ error: "Not found" }, 404);

  let body: { agree?: unknown };
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: "Invalid JSON." }, 400);
  }
  if (typeof body?.agree !== "boolean") return jsonResponse({ error: "agree must be true or false." }, 400);

  const personId = aiConsentPersonId(session);
  await setAiConsent(personId, body.agree);
  if (body.agree) await track("ai_consent_given", { userId: personId, accountId: session.user.id });
  return jsonResponse({ consented: body.agree });
}
