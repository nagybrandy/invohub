// app/api/admin/users/[id]/activity+api.ts
// Admin: one user's event timeline (whitelisted props only, never invoice
// content). Every view is itself recorded as admin_viewed_user_activity under
// the admin, with the viewed user as entity, so admins see who looked at whom.
import { getUserActivity } from "@/lib/admin/analytics";
import { requireAdminWithStepUp } from "@/lib/admin/step-up";
import { track } from "@/lib/analytics/track";
import { resolveIdParam } from "@/lib/api/resolve-id-param";
import { jsonResponse, requireSession, unauthorizedResponse } from "@/lib/api/session";

type Params = { id: string };

export async function GET(request: Request, { params }: { params: Promise<Params> }) {
  const session = await requireSession(request);
  if (!session) return unauthorizedResponse();

  const denied = await requireAdminWithStepUp(session);
  if (denied) return denied;

  const id = await resolveIdParam(request, params);
  if (!id) return jsonResponse({ error: "User id is required." }, 400);

  await track("admin_viewed_user_activity", { userId: session.user.id, actorId: session.user.id, entityId: id, platform: "web" });
  return jsonResponse({ events: await getUserActivity(id) });
}
