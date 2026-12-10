// app/api/payments/barion+api.ts
// The issuer's own Barion shop for online invoice payment (owner/admin).
// PUT { posKey, payee } save (POSKey encrypted, never returned) ·
// PATCH { enabled } · DELETE disconnect.
import { jsonResponse, requireSession, unauthorizedResponse } from "@/lib/api/session";
import { canChangeBilling, forbiddenResponse } from "@/lib/billing/route-helpers";
import { disconnectBarion, getBarionStatus, saveBarionAccount, setBarionEnabled } from "@/lib/payments/online/barion-account";

async function manager(request: Request) {
  const session = await requireSession(request);
  if (!session) return { response: unauthorizedResponse() };
  if (!canChangeBilling(session)) return { response: forbiddenResponse() };
  return { session };
}

export async function PUT(request: Request) {
  const got = await manager(request);
  if ("response" in got) return got.response;
  const body = (await request.json().catch(() => ({}))) as { posKey?: unknown; payee?: unknown };
  const result = await saveBarionAccount(got.session.user.id, {
    posKey: typeof body.posKey === "string" ? body.posKey : undefined,
    payee: typeof body.payee === "string" ? body.payee : undefined,
  });
  if (!result.ok) {
    if (result.code === "notConfigured") return jsonResponse({ error: "Barion is not available.", code: "barionNotConfigured" }, 503);
    return jsonResponse({ error: `Invalid ${result.field}.`, code: "invalid", field: result.field }, 400);
  }
  return jsonResponse({ barion: await getBarionStatus(got.session.user.id) });
}

export async function PATCH(request: Request) {
  const got = await manager(request);
  if ("response" in got) return got.response;
  const body = (await request.json().catch(() => ({}))) as { enabled?: unknown };
  if (typeof body.enabled !== "boolean") return jsonResponse({ error: "enabled (boolean) required." }, 400);
  if (!(await setBarionEnabled(got.session.user.id, body.enabled))) return jsonResponse({ error: "Barion is not connected.", code: "notConnected" }, 404);
  return jsonResponse({ barion: await getBarionStatus(got.session.user.id) });
}

export async function DELETE(request: Request) {
  const got = await manager(request);
  if ("response" in got) return got.response;
  await disconnectBarion(got.session.user.id);
  return jsonResponse({ barion: await getBarionStatus(got.session.user.id) });
}
