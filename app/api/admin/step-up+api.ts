// app/api/admin/step-up+api.ts
// Admin second factor (lib/admin/step-up.ts). GET: is this session verified?
// POST { action: "send" }: e-mail a code to the signed-in admin's own login
// address. POST { action: "verify", code }: confirm it. Role-checked, but
// deliberately NOT step-up-checked (it is how step-up is obtained).
import { isStepUpValid, sendAdminCode, verifyAdminCode } from "@/lib/admin/step-up";
import { requireAdminAccess } from "@/lib/api/permissions";
import { jsonResponse, requireSession, unauthorizedResponse } from "@/lib/api/session";

type AdminSessionLike = { user: { id: string; role?: string | null; email?: string | null }; session?: { id: string } | null };

async function adminSession(request: Request): Promise<{ s: AdminSessionLike & { session: { id: string } } } | { res: Response }> {
  const s = (await requireSession(request)) as AdminSessionLike | null;
  if (!s) return { res: unauthorizedResponse() };
  const denied = requireAdminAccess(s);
  if (denied) return { res: denied };
  if (!s.session?.id) return { res: unauthorizedResponse() };
  return { s: s as AdminSessionLike & { session: { id: string } } };
}

export async function GET(request: Request) {
  const r = await adminSession(request);
  if ("res" in r) return r.res;
  return jsonResponse({ verified: await isStepUpValid(r.s.session.id, r.s.user.id) });
}

export async function POST(request: Request) {
  const r = await adminSession(request);
  if ("res" in r) return r.res;
  const { s } = r;

  let body: { action?: unknown; code?: unknown };
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: "invalid_json" }, 400);
  }

  if (body?.action === "send") {
    if (!s.user.email) return jsonResponse({ error: "no_email" }, 400);
    const sent = await sendAdminCode({ userId: s.user.id, sessionId: s.session.id, email: s.user.email });
    if (sent.ok) return jsonResponse({ sent: true });
    return jsonResponse({ error: sent.reason }, sent.reason === "too_soon" ? 429 : 502);
  }

  if (body?.action === "verify" && typeof body.code === "string") {
    const v = await verifyAdminCode(s.session.id, s.user.id, body.code);
    return v.ok ? jsonResponse({ verified: true }) : jsonResponse({ error: v.reason }, 400);
  }

  return jsonResponse({ error: "invalid_request" }, 400);
}
