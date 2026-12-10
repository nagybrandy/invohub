// app/api/nav/incoming+api.ts
// Incoming (supplier) invoices.
//   GET               -> the account's stored incoming invoices, newest first.
//   GET ?sync=true    -> legacy fixed demo stub, dev/seed environments only.
//   POST { days? }    -> real sync from NAV (queryInvoiceDigest INBOUND) with the
//                        company's own NAV technical user; 409 { code } when the
//                        account cannot sync, 502 navUnavailable when NAV fails.
import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { incomingInvoice } from "@/db/schema";
import { jsonResponse, requireSession, unauthorizedResponse } from "@/lib/api/session";
import { isDevSeedAllowed } from "@/lib/dev/seed-guard";
import { IncomingSyncError, syncIncomingFromNav, syncIncomingInvoices } from "@/lib/nav/incoming-sync";

export async function GET(request: Request) {
  const session = await requireSession(request);
  if (!session) return unauthorizedResponse();

  const url = new URL(request.url);
  if (url.searchParams.get("sync") === "true") {
    // The "NAV" incoming sync is a hardcoded demo stub (lib/nav/client.ts's
    // fetchIncomingInvoices) — it contacts no NAV environment and returns
    // two invented supplier invoices. Behind the same guard as the demo
    // seed (app/api/dev/seed+api.ts) so it can never write fabricated cost
    // invoices into a real user's books. requireSession runs first (above)
    // so an unauthenticated caller still gets 401, not 404 — only the sync
    // branch is disabled, not the whole route.
    if (!isDevSeedAllowed()) return jsonResponse({ error: "Not found." }, 404);
    const { synced, invoices } = await syncIncomingInvoices(session.user.id);
    return jsonResponse({ synced, invoices });
  }

  const invoices = await db
    .select()
    .from(incomingInvoice)
    .where(eq(incomingInvoice.userId, session.user.id));

  return jsonResponse({ invoices });
}

async function listIncoming(userId: string) {
  return db.select().from(incomingInvoice).where(eq(incomingInvoice.userId, userId)).orderBy(desc(incomingInvoice.issueDate));
}

export async function POST(request: Request) {
  const session = await requireSession(request);
  if (!session) return unauthorizedResponse();

  const body = (await request.json().catch(() => ({}))) as { days?: unknown };
  const days = typeof body?.days === "number" && Number.isFinite(body.days) ? body.days : undefined;
  try {
    const { synced, scanned } = await syncIncomingFromNav(session.user.id, { days });
    return jsonResponse({ synced, scanned, invoices: await listIncoming(session.user.id) });
  } catch (error) {
    if (error instanceof IncomingSyncError) return jsonResponse({ error: error.message, code: error.code }, 409);
    // NAV/network failures: logged without credentials, never echoed to the client.
    console.error("[POST /api/nav/incoming]", error instanceof Error ? error.message.slice(0, 200) : "unknown error");
    return jsonResponse({ error: "NAV is not reachable right now.", code: "navUnavailable" }, 502);
  }
}
